require "test_helper"


class ObservatoryTest < ActionDispatch::IntegrationTest
  setup do
    Observatory.import_countries if ActiveRecord::Base.connection.select_value("SELECT count(*) FROM countries").zero?
    @now = Time.utc(2026,12,7,12)
    travel_to @now
    ProviderSnapshot.create!(key: "usgs", fetched_at: @now)
  end

  def with_http(replacement)
    original = ProviderHttp.method(:read)
    ProviderHttp.define_singleton_method(:read, replacement)
    yield
  ensure
    ProviderHttp.define_singleton_method(:read, original)
  end

  def feature(id,x,y,days: 0, mag: 5.6, revision: @now)
    { "id"=>id,"geometry"=>{"coordinates"=>[x,y,24]},"properties"=>{"time"=>(@now-days.days-1.hour).to_i*1000,
      "updated"=>revision.to_i*1000,"mag"=>mag,"place"=>"Registro #{id}"} }
  end

  def query(args)
    get "/api/v1/layers/earthquakes", params: args
    assert_response :success
    response.parsed_body
  end

  test "país y línea temporal consultan todos los registros antes de paginar" do
    UsgsSyncService.ingest(201.times.map { |i| feature("sea#{i}",-76,-32) } + [feature("chile",-70.66,-33.45,days: 1)])
    get "/api/v1/earthquakes"
    assert_equal 200,response.parsed_body.size
    get "/api/v1/earthquakes/search",params: {country: "sea",mag: 5}
    assert_equal 5,response.parsed_body.size
    result = query(country: "CHL",limit: 1)
    assert_equal ["chile"], result.dig("data","events").pluck("id")
    all = query(view: "clusters",limit: 1)
    assert_equal 202,all.dig("meta","total")
    assert_equal 202,all.dig("data","timeline").sum { |bin| bin["count"] }
    assert_equal 202,all.dig("data","clusters").sum { |bin| bin["count"] }
    next_page = query(limit: 1,cursor: all.dig("meta","next_cursor"))
    assert_not_equal all.dig("data","events",0,"id"),next_page.dig("data","events",0,"id")
  end

  test "países sin partes degeneradas y con un único sentido de giro" do
    Observatory.import_countries
    db = ActiveRecord::Base.connection
    degenerate = db.select_values(<<~SQL)
      SELECT DISTINCT c.id FROM countries c, ST_Dump(c.boundary) part
      WHERE ST_Area(part.geom) < #{Observatory::MIN_PART_AREA} ORDER BY 1
    SQL
    assert_empty degenerate
    assert_equal 0, db.select_value("SELECT count(*) FROM countries WHERE NOT ST_IsPolygonCW(boundary)")
    assert_equal 1, db.select_value("SELECT ST_NumGeometries(boundary) FROM countries WHERE id='SDN'")

    get "/api/v1/countries"
    assert_response :success
    shapes = response.parsed_body["data"].to_h { |f| [f["id"], f.dig("geometry","coordinates")] }
    sudan = shapes.fetch("SDN")
    assert_equal 1, sudan.size
    assert_operator sudan.dig(0,0).size, :>, 4
    # Anillo exterior en sentido horario tras redondear a 5 decimales: área de Gauss negativa.
    shapes.each do |id, polygons|
      polygons.each do |(ring)|
        area = ring.each_cons(2).sum { |(x1,y1),(x2,y2)| x1*y2 - x2*y1 }
        assert_operator area, :<, 0, "#{id} tiene un anillo exterior antihorario"
      end
    end
  end

  test "islas y caja que cruza 180 grados" do
    UsgsSyncService.ingest([feature("fiji",178.43,-18.13),feature("dateline",-179.8,-18.13)])
    assert_includes query(country: "FJI").dig("data","events").pluck("id"),"fiji"
    assert_equal 2,query(bbox: "175,-25,-175,-10").dig("meta","total")
  end

  test "revisión más reciente prevalece y registro histórico conserva coordenadas" do
    UsgsSyncService.ingest([feature("q",-70,-33),feature("q",-71,-32,mag: 6,revision: @now+1.minute),{}])
    UsgsSyncService.ingest([feature("q",0,0)])
    get "/api/v1/layers/earthquakes/q"
    assert_equal 6,response.parsed_body.dig("data","magnitude")
    row=Earthquake.create!(external_id: "antiguo",coordinates: [-70,-33,12],occurred_at: @now,magnitude: 5)
    assert_equal "POINT(-70 -33)",Earthquake.where(id: row.id).pick(Arel.sql("ST_AsText(epicenter)"))
  end

  test "datos ausentes, anteriores y suspensión por HTTP" do
    record=ProviderSnapshot.fetch_data("example",ttl: 1.hour,suspend_http: true){raise ProviderHttp::ResponseError}
    assert_equal "unavailable",record.envelope("src","estimated",1.hour).dig(:meta,:status)
    travel 3.hours
    ProviderSnapshot.fetch_data("example",ttl: 1.hour){flunk "Una fuente suspendida no debe consultarse"}
    ProviderSnapshot.create!(key:"weather:1.0:1.0",payload:{ "hours"=>[] },fetched_at: 2.hours.ago)
    with_http(->(*,**){ raise Net::ReadTimeout }) do
      get "/api/v1/layers/weather",params:{lat:1,lng:1}
      assert_response :success
      assert_equal "stale",response.parsed_body.dig("meta","status")
    end
    get "/api/v1/layers/weather",params:{lat:97,lng:1}
    assert_response :bad_request
    assert_equal 0,query(country:"FJI").dig("meta","total")
  end

  test "un fallo de NASA o CelesTrak queda aislado y la simulación sigue disponible" do
    calls = 0
    with_http(->(*, **) { calls += 1; raise ProviderHttp::ResponseError }) do
      get "/api/v1/layers/imagery", params: { date: "2026-12-07" }
      assert_response :service_unavailable
      assert_equal "unavailable", response.parsed_body.dig("meta", "status")
      get "/api/v1/layers/iss"
      assert_response :service_unavailable
      get "/api/v1/layers/iss"
      assert_equal 2, calls
      assert_predicate ProviderSnapshot.find_by!(key: "iss:25544"), :suspended?
      get "/api/v1/layers/aircraft", params: {bbox: "-75,-38,-68,-30"}
      assert_response :success
      assert_equal "simulated", response.parsed_body.dig("meta", "mode")
      assert response.parsed_body.fetch("data").any?
    end
  end

  test "la captura anterior conserva su fecha y USGS mantiene la última sincronización al fallar" do
    ProviderSnapshot.create!(key: "gibs:terra", fetched_at: @now, payload: {
      intervals: [["2026-12-01", "2026-12-03"]], matrix: "GoogleMapsCompatible_Level9"
    })
    get "/api/v1/layers/imagery", params: {date: "2026-12-07"}
    assert_equal "2026-12-03", response.parsed_body.dig("data", "served_date")
    get "/api/v1/layers/imagery", params: {date: "2026-11-30"}
    assert_response :service_unavailable
    with_http(->(*, **) { raise Net::ReadTimeout }) do
      assert_raises(Net::ReadTimeout) { UsgsSyncService.call }
      assert_equal "stale", query(country: "CHL").dig("meta", "status")
    end
  end

  test "la imagen NASA no sirve el mosaico del día en curso porque aún está incompleto" do
    ProviderSnapshot.create!(key: "gibs:terra", fetched_at: @now, payload: {
      intervals: [["2026-11-01", "2026-12-07"]], matrix: "GoogleMapsCompatible_Level9"
    })
    get "/api/v1/layers/imagery", params: {date: "2026-12-07"}
    assert_equal "2026-12-06", response.parsed_body.dig("data", "served_date")
    get "/api/v1/layers/imagery", params: {date: "2026-12-02"}
    assert_equal "2026-12-02", response.parsed_body.dig("data", "served_date")
  end

  test "el mapa mensual contiene todos los epicentros incluso con magnitud desconocida" do
    rows = 204.times.map { |i| feature("low#{i}", -70, -33, mag: 1.2) }
    rows.first["properties"]["mag"] = nil
    blast = feature("blast", -70, -33)
    blast["properties"]["type"] = "quarry blast"
    UsgsSyncService.ingest(rows + [blast])
    result = query(view: "epicenters", min_mag: "all", limit: 2, from: (@now-30.days).iso8601, to: @now.iso8601)
    assert_equal 204, result.dig("meta", "total")
    assert_equal 2, result.dig("data", "events").length
    assert_equal 204, result.dig("data", "epicenters").length
    assert_includes result.dig("data", "epicenters"), ["low0", -70, -33, nil]
  end

  test "proxy de predicción usa destino configurado y devuelve solo texto" do
    keys=%w[FLOWISE_URL FLOWISE_CHATFLOW_ID FLOWISE_API_KEY]
    previous=ENV.to_h.slice(*keys)
    ENV.update(keys.zip(["http://flowise.test","flow","test-secret"]).to_h)
    with_http(->(url,message:,token:){ raise "wrong destination" unless url == "http://flowise.test/api/v1/prediction/flow" && token == "test-secret" && message[:question] == "hola"; '{"text":"respuesta"}' }) do
      post "/api/v1/chat",params:{message:"hola"},as: :json
      assert_equal "respuesta",response.parsed_body.dig("data","answer")
    end
  ensure
    keys.each { |k| ENV[k]=previous[k] }
  end
end
