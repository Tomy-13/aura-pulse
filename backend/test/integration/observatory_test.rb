require "test_helper"


class ObservatoryTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper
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
    get "/api/v1/earthquakes/search",params: {country: "%",mag: 5}
    assert_equal [],response.parsed_body, "% se busca literalmente"
    get "/api/v1/earthquakes/search",params: {country: {a: 1}}
    assert_response :bad_request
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

  LIVE_AIRCRAFT = { "ac" => [
    { "hex" => "e48d3e", "flight" => "LAN800  ", "r" => "CC-BGA", "t" => "B789", "desc" => "BOEING 787-9", "lat" => -33.4, "lon" => -70.7,
      "alt_baro" => 37000, "gs" => 480.5, "track" => 201.3, "baro_rate" => -64, "squawk" => "1234", "emergency" => "none", "seen_pos" => 1.5 },
    { "hex" => "e48d3f", "flight" => "TAXI1", "lat" => -33.5, "lon" => -70.5, "alt_baro" => "ground", "gs" => 3 },
    { "hex" => "abcdef", "lat" => 10, "lon" => 10, "alt_baro" => 9000, "track" => 90 },
    { "hex" => "bad", "lat" => -33.5, "lon" => -70.5, "alt_baro" => 9000, "track" => 90 }
  ] }.freeze

  test "los aviones en vivo se normalizan, descartan los que están en tierra y se recortan a la región" do
    urls = []
    with_http(->(url, **) { urls << url; LIVE_AIRCRAFT.to_json }) do
      get "/api/v1/layers/aircraft", params: {bbox: "-75,-38,-68,-30"}
    end
    assert_response :success
    assert_equal "live", response.parsed_body.dig("meta", "mode")
    assert_equal "adsb.fi", response.parsed_body.dig("meta", "source")
    assert_includes urls.first, "opendata.adsb.fi/api/v2/lat/"
    plane = response.parsed_body.fetch("data").sole
    assert_equal({ "id" => "e48d3e", "callsign" => "LAN800", "registration" => "CC-BGA", "type" => "B789", "altitude_m" => 11278, "speed_kmh" => 890,
                   "heading_deg" => 201.3, "vertical_rate_fpm" => -64, "squawk" => "1234" }, plane.slice("id", "callsign", "registration", "type", "altitude_m", "speed_kmh", "heading_deg", "vertical_rate_fpm", "squawk"))
    assert_nil plane["emergency"]
    assert_equal "live", plane["source"]
  end

  test "si el primer proveedor de aviones falla se consulta el segundo" do
    with_http(->(url, **) { raise ProviderHttp::ResponseError, "HTTP 502" if url.include?("adsb.fi"); LIVE_AIRCRAFT.to_json }) do
      get "/api/v1/layers/aircraft", params: {bbox: "-75,-38,-68,-30"}
    end
    assert_equal "adsb.lol", response.parsed_body.dig("meta", "source")
    assert_equal "live", response.parsed_body.dig("meta", "mode")
  end

  test "la ficha del avión combina modelo y ruta y rechaza identificadores inválidos" do
    replies = {
      "aircraft/e48d3e" => { "response" => { "aircraft" => { "type" => "787-9", "manufacturer" => "Boeing", "registration" => "CC-BGA", "url_photo_thumbnail" => nil } } },
      "callsign/LAN800" => { "response" => { "flightroute" => { "callsign" => "LAN800", "airline" => { "name" => "LATAM" },
                             "origin" => { "iata_code" => "SCL" }, "destination" => { "iata_code" => "MAD" } } } }
    }
    with_http(->(url, **) { replies.fetch(url.delete_prefix("https://api.adsbdb.com/v0/")).to_json }) do
      get "/api/v1/layers/aircraft/E48D3E", params: {callsign: "lan800"}
    end
    assert_response :success
    assert_equal "Boeing", response.parsed_body.dig("data", "aircraft", "manufacturer")
    assert_equal ["SCL", "MAD"], response.parsed_body.dig("data", "route").values_at("origin", "destination").pluck("iata_code")
    get "/api/v1/layers/aircraft/zzz"
    assert_response :bad_request
    get "/api/v1/layers/aircraft/e48d3e", params: {callsign: "../x"}
    assert_response :bad_request
  end

  test "un avión desconocido para adsbdb no rompe la ficha" do
    with_http(->(*, **) { raise ProviderHttp::ResponseError, "HTTP 404" }) do
      get "/api/v1/layers/aircraft/e48d3e", params: {callsign: "LAN800"}
    end
    assert_response :service_unavailable
    assert_equal "unavailable", response.parsed_body.dig("meta", "status")
    assert_nil response.parsed_body.dig("data", "aircraft")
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

  USGS_DETAIL = {
    "properties" => {
      "mag" => 7.1, "magType" => "mww", "status" => "reviewed", "sig" => 1200, "nst" => 90, "gap" => 31, "rms" => 0.7,
      "mmi" => 7.84, "cdi" => 6.2, "felt" => 3500, "alert" => "orange", "tsunami" => 1,
      "products" => {
        "shakemap" => [{ "contents" => { "download/intensity.jpg" => { "url" => "https://earthquake.usgs.gov/product/shakemap/x/intensity.jpg" } } }],
        "nearby-cities" => [{ "contents" => { "nearby-cities.json" => { "url" => "https://earthquake.usgs.gov/product/nearby-cities/x/nearby-cities.json" } } }],
        "tectonic-summary" => [{ "contents" => { "tectonic-summary.inc.html" => { "bytes" => "<p>Subducción de <b>Nazca</b> &amp; Sudamérica.</p>" } } }]
      }
    }
  }.freeze
  CITIES = [{ "name" => "Coquimbo", "distance" => 12.4, "direction" => "NE", "population" => 163_000 },
            { "name" => "La Serena", "distance" => 20, "direction" => "N", "population" => 220_000 }].freeze

  test "la ficha del sismo reúne producto USGS y secuencia sísmica local" do
    UsgsSyncService.ingest([feature("main", -71.3, -29.9, days: 1, mag: 7.1), feature("after", -71.2, -29.8, days: 0, mag: 5.0),
                            feature("before", -71.3, -30.0, days: 5, mag: 4.6), feature("far", -60, -10, days: 0, mag: 5.0)])
    seen = []
    with_http(lambda { |url, **|
      seen << url
      case url
      when /detail\/main\.geojson/ then USGS_DETAIL.to_json
      when /nearby-cities/ then CITIES.to_json
      else raise ProviderHttp::ResponseError
      end
    }) do
      get "/api/v1/layers/earthquakes/main/details"
    end
    assert_response :success
    data = response.parsed_body.fetch("data")
    assert_equal 7.8, data.dig("shaking", "mmi")
    assert_equal "Severo", data.dig("shaking", "name")
    assert_equal 3500, data.dig("felt", "reports")
    assert data["tsunami"]
    assert_equal "orange", data["pager_alert"]
    assert_equal ["Coquimbo", "La Serena"], data["nearby_cities"].pluck("name")
    assert_equal 12, data["nearby_cities"].first["distance_km"]
    assert_equal "Subducción de Nazca & Sudamérica.", data["tectonic_summary"]
    sequence = data.fetch("sequence")
    assert_equal 1, sequence.dig("after", "count")
    assert_equal "after", sequence.dig("after", "strongest", "id")
    assert_equal 1, sequence.dig("before", "count")
    assert_equal "before", sequence.dig("before", "strongest", "id")
    assert_equal 7, sequence.dig("after", "per_day").size
    assert_equal 2, seen.count { |url| url.include?("/product/") || url.include?("detail") }
  end

  test "la ficha tolera que fallen las ciudades y rechaza eventos desconocidos" do
    UsgsSyncService.ingest([feature("main", -71.3, -29.9, days: 1, mag: 7.1)])
    with_http(lambda { |url, **| url.include?("detail") ? USGS_DETAIL.to_json : raise(ProviderHttp::ResponseError) }) do
      get "/api/v1/layers/earthquakes/main/details"
    end
    assert_response :success
    assert_equal [], response.parsed_body.dig("data", "nearby_cities")
    get "/api/v1/layers/earthquakes/nope/details"
    assert_response :not_found
    get "/api/v1/layers/earthquakes/nope/photo"
    assert_response :not_found
  end

  test "la foto usa Pexels, cae a Unsplash y nunca expone las claves" do
    keys = %w[PEXELS_API_KEY UNSPLASH_ACCESS_KEY]
    previous = ENV.to_h.slice(*keys)
    UsgsSyncService.ingest([feature("main", -71.3, -29.9, days: 1)])
    Earthquake.where(external_id: "main").update_all(place: "10 km SW of Coquimbo, Chile")
    ENV["PEXELS_API_KEY"] = nil
    ENV["UNSPLASH_ACCESS_KEY"] = nil
    # Sin claves y sin fotos de Commons cerca: la ficha se muestra sin foto.
    with_http(->(url, **) { url.include?("commons") || url.include?("wikidata") ? { "query" => { "geosearch" => [] } }.to_json : raise("sin claves no se pide") }) do
      get "/api/v1/layers/earthquakes/main/photo"
    end
    assert_response :service_unavailable
    ProviderSnapshot.where("key LIKE 'photos:%'").delete_all
    ENV["PEXELS_API_KEY"] = "pexels-secret"
    ENV["UNSPLASH_ACCESS_KEY"] = "unsplash-secret"
    pexels = { "photos" => [{ "src" => { "large" => "https://images.pexels.com/a.jpg" }, "url" => "https://www.pexels.com/photo/1/", "width" => 800, "height" => 500,
                              "photographer" => "Ana", "photographer_url" => "https://www.pexels.com/@ana", "alt" => "Bahía" },
                            { "src" => { "large" => "https://evil.example/b.jpg" }, "url" => "https://www.pexels.com/photo/2/" }] }
    queries = []
    with_http(lambda { |url, query: nil, headers: nil, **|
      next({ "query" => { "geosearch" => [] } }.to_json) if url.include?("commons") || url.include?("wikidata")
      queries << [url, query&.fetch(:query), headers]
      pexels.to_json if url.include?("pexels")
    }) do
      get "/api/v1/layers/earthquakes/main/photo"
    end
    assert_response :success
    photos = response.parsed_body.dig("data", "photos")
    assert_equal ["https://images.pexels.com/a.jpg"], photos.pluck("url")
    assert_equal "Coquimbo, Chile", queries.first[1]
    assert_equal({ "Authorization" => "pexels-secret" }, queries.first[2])
    refute_includes response.body, "pexels-secret"
    ProviderSnapshot.where("key LIKE 'photos:%'").delete_all
    unsplash = { "results" => [{ "urls" => { "regular" => "https://images.unsplash.com/c.jpg" }, "links" => { "html" => "https://unsplash.com/photos/c", "download_location" => "https://api.unsplash.com/photos/c/download" },
                                 "user" => { "name" => "Luis", "links" => { "html" => "https://unsplash.com/@luis" } }, "width" => 900, "height" => 600 }] }
    tracked = []
    with_http(lambda { |url, headers: nil, **|
      next({ "query" => { "geosearch" => [] } }.to_json) if url.include?("commons") || url.include?("wikidata")
      next({ "photos" => [] }.to_json) if url.include?("pexels")
      next unsplash.to_json if url.include?("search/photos")
      tracked << [url, headers]
      "{}"
    }) do
      get "/api/v1/layers/earthquakes/main/photo"
    end
    photo = response.parsed_body.dig("data", "photos", 0)
    assert_equal "Unsplash", photo["provider"]
    assert_includes photo["page_url"], "utm_source=aura_pulse"
    assert_equal [["https://api.unsplash.com/photos/c/download", { "Authorization" => "Client-ID unsplash-secret" }]], tracked
    refute_includes response.body, "unsplash-secret"
    refute_includes response.body, "download_location"
  ensure
    keys.each { |k| ENV[k] = previous[k] }
  end

  test "la consulta de foto quita la distancia y el rumbo" do
    assert_equal "Coquimbo, Chile", PlacePhotos.query("10 km SW of Coquimbo, Chile")
    assert_equal "Kermadec Islands region", PlacePhotos.query("Kermadec Islands region")
  end

  test "la localidad de referencia sale del texto de USGS, con su distancia declarada" do
    assert_equal({ name: "Kokopo", region: "Papua New Guinea", km: 120.0 }, PlacePhotos.reference("120 km SSW of Kokopo, Papua New Guinea"))
    assert_equal({ name: "Fiji Islands", region: nil, km: nil }, PlacePhotos.reference("south of the Fiji Islands"))
    assert_equal({ name: "Kermadec Islands", region: nil, km: nil }, PlacePhotos.reference("Kermadec Islands region"))
    # Gran círculo con el radio medio IUGG: 1° de meridiano son 2πR/360 = 111,195 km.
    assert_equal 111.2, PlacePhotos.distance_km(0, 0, 1, 0)
    assert_equal 0.0, PlacePhotos.distance_km(-29.3, -177.8, -29.3, -177.8)
  end

  test "fallas activas de GEM por caja, con antimeridiano y sin red" do
    Observatory.import_faults
    db = ActiveRecord::Base.connection
    assert_equal 13_696, db.select_value("SELECT count(*) FROM active_faults")
    assert_equal 0, db.select_value("SELECT count(*) FROM active_faults WHERE NOT ST_IsValid(geom) OR ST_NPoints(geom) < 2")
    with_http(->(*, **) { raise "sin red" }) do
      get "/api/v1/layers/faults", params: { bbox: "-122.2,37.6,-121.6,38.1" }
    end
    assert_response :success
    body = response.parsed_body
    assert_match(/GEM Global Active Faults/, body.dig("meta", "source"))
    diablo = body.dig("data", "features").find { |f| f.dig("properties", "name") == "Mount Diablo Thrust" }
    # GEM: tasa "(más probable, mín, máx)" en mm/año; Mount Diablo Thrust es "(1.55,0.8,2.22)".
    assert_equal 1.55, diablo.dig("properties", "slip_rate_mm_yr")
    assert_equal "Reverse", diablo.dig("properties", "slip_type")
    assert_equal "LineString", diablo.dig("geometry", "type")
    # Una caja que cruza 180° reúne los dos lados (Fiyi y Tonga).
    get "/api/v1/layers/faults", params: { bbox: "175,-25,-175,-10" }
    lngs = response.parsed_body.dig("data", "features").flat_map { |f| f.dig("geometry", "coordinates").map(&:first) }
    assert lngs.any?(&:positive?) && lngs.any?(&:negative?)
    get "/api/v1/layers/faults", params: { bbox: "10,5,0,1" }
    assert_response :bad_request
  end

  SHAKEMAP_URL = "https://earthquake.usgs.gov/pdl/products/urn:usgs-product:us:shakemap:main:1/contents/download/cont_mmi.json"
  CONTOURS = { "type" => "FeatureCollection", "features" => [
    { "type" => "Feature", "properties" => { "value" => 4, "units" => "mmi", "color" => "#80ffff", "weight" => 4 },
      "geometry" => { "type" => "MultiLineString", "coordinates" => [[[-71.4, -29.8], [-71.2, -29.7], [-71.1, -29.9]]] } },
    { "type" => "Feature", "properties" => { "value" => "x" }, "geometry" => { "type" => "Point", "coordinates" => [0, 0] } }
  ] }.freeze

  test "los anillos de intensidad vienen del ShakeMap de USGS y solo de su dominio" do
    UsgsSyncService.ingest([feature("main", -71.3, -29.9, mag: 7.1)])
    detail = ->(url) { { "properties" => { "products" => { "shakemap" => [{ "contents" => { "download/cont_mmi.json" => { "url" => url } } }] } } } }
    with_http(lambda { |url, **| url.include?("detail/main") ? detail.(SHAKEMAP_URL).to_json : CONTOURS.to_json }) do
      get "/api/v1/layers/earthquakes/main/shakemap"
    end
    assert_response :success
    features = response.parsed_body.dig("data", "features")
    assert_equal 1, features.size
    assert_equal({ "mmi" => 4, "color" => "#80ffff" }, features.first["properties"])
    assert_equal "USGS ShakeMap", response.parsed_body.dig("meta", "source")
    # Una URL fuera de earthquake.usgs.gov no se sigue: la capa queda indisponible.
    UsgsSyncService.ingest([feature("other", -71.3, -29.9, mag: 6.1)])
    with_http(lambda { |url, **| url.include?("detail/other") ? detail.("https://example.com/cont_mmi.json").to_json : raise("no debe pedirse") }) do
      get "/api/v1/layers/earthquakes/other/shakemap"
    end
    assert_response :service_unavailable
    get "/api/v1/layers/earthquakes/desconocido/shakemap"
    assert_response :not_found
  end

  test "en demostración los sismos sintéticos no tienen ShakeMap" do
    UsgsSyncService.ingest([feature("main", -71.3, -29.9, mag: 7.1)])
    previous, ENV["AURA_DEMO"] = ENV["AURA_DEMO"], "1"
    with_http(->(*, **) { raise "sin red" }) { get "/api/v1/layers/earthquakes/main/shakemap" }
    assert_response :service_unavailable
    assert_equal "unavailable", response.parsed_body.dig("meta", "status")
  ensure
    ENV["AURA_DEMO"] = previous
  end

  test "en demostración la ficha no deriva datos de la magnitud" do
    UsgsSyncService.ingest([feature("main", -71.3, -29.9, days: 1, mag: 7.8), feature("after", -71.2, -29.8, days: 0, mag: 5.0)])
    previous, ENV["AURA_DEMO"] = ENV["AURA_DEMO"], "1"
    with_http(->(*, **) { raise "sin red" }) { get "/api/v1/layers/earthquakes/main/details" }
    assert_response :success
    data = response.parsed_body["data"]
    %w[magnitude_type status significance stations gap_deg rms shaking felt pager_alert tsunami tectonic_summary].each do |field|
      assert_nil data[field], "#{field} no tiene fuente en demostración"
    end
    assert_equal [], data["nearby_cities"]
    assert_equal 1, data.dig("sequence", "after", "count")
  ensure
    ENV["AURA_DEMO"] = previous
  end
end

class PlacePhotosCommonsTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def with_http(replacement)
    original = ProviderHttp.method(:read)
    ProviderHttp.define_singleton_method(:read, replacement)
    yield
  ensure
    ProviderHttp.define_singleton_method(:read, original)
  end

  def quake(id, lng, lat, mag: 5.6, hours: 1)
    now = Time.current
    { "id" => id, "geometry" => { "coordinates" => [lng, lat, 30] },
      "properties" => { "time" => ((now - hours.hours).to_f * 1000).to_i, "updated" => (now.to_f * 1000).to_i,
                        "mag" => mag, "place" => "Kermadec Islands region", "type" => "earthquake" } }
  end

  # Epicentro de prueba en (-29.3, -177.8): 0,0108° de latitud son 1,2 km.
  NEARBY = { "query" => { "geosearch" => [
    { "title" => "File:Bahía cercana.jpg", "dist" => 1200.4, "lat" => -29.3108, "lon" => -177.8 },
    { "title" => "File:Mapa de la región.png", "dist" => 300, "lat" => -29.3027, "lon" => -177.8 },
    { "title" => "File:ISS043-E-3962 - View of Earth.jpg", "dist" => 400, "lat" => -29.3036, "lon" => -177.8 },
    { "title" => "File:Sin licencia.jpg", "dist" => 2000, "lat" => -29.318, "lon" => -177.8 },
    { "title" => "File:Host ajeno.jpg", "dist" => 2500, "lat" => -29.3225, "lon" => -177.8 },
    { "title" => "File:Cerro lejano.jpg", "dist" => 8000, "lat" => -29.372, "lon" => -177.8 }
  ] } }.freeze

  def image(title, url, license: "CC BY-SA 4.0", width: 1280, original: 4000, categories: "Coasts of New Zealand")
    { "title" => title, "imageinfo" => [{
      "mime" => "image/jpeg", "thumburl" => url, "thumbwidth" => width, "thumbheight" => 720, "width" => original,
      # Commons devuelve las URL codificadas ("Bah%C3%ADa"), como aquí.
      "descriptionurl" => "https://commons.wikimedia.org/wiki/#{ERB::Util.url_encode(title.tr(' ', '_'))}",
      "extmetadata" => {
        "LicenseShortName" => license && { "value" => license },
        "LicenseUrl" => { "value" => "https://creativecommons.org/licenses/by-sa/4.0" },
        "Artist" => { "value" => '<a href="https://commons.wikimedia.org/wiki/User:Ana">Ana &amp; Luis</a>' },
        "ObjectName" => { "value" => title.delete_prefix("File:").sub(/\.jpg\z/, "") },
        "Categories" => { "value" => categories }
      }.compact
    }] }
  end

  def infos
    { "query" => { "pages" => {
      "1" => image("File:Bahía cercana.jpg", "https://upload.wikimedia.org/a.jpg"),
      "2" => image("File:Sin licencia.jpg", "https://upload.wikimedia.org/b.jpg", license: nil),
      "3" => image("File:Host ajeno.jpg", "https://evil.example/c.jpg"),
      "4" => image("File:Cerro lejano.jpg", "https://upload.wikimedia.org/d.jpg")
    } } }
  end

  test "las fotos salen de Commons por coordenadas del epicentro, sin claves y con licencia" do
    keys = %w[PEXELS_API_KEY UNSPLASH_ACCESS_KEY]
    previous = ENV.to_h.slice(*keys)
    keys.each { |k| ENV[k] = nil }
    UsgsSyncService.ingest([quake("kermadec", -177.8, -29.3)])
    # Variable local: el stub corre con self = ProviderHttp y no ve los métodos del test.
    images = infos
    calls = []
    with_http(lambda { |url, query: nil, headers: nil, **|
      calls << { url: url, query: query, headers: headers }
      # Faltan fotos para llegar a 3: se busca la localidad, que no aparece en Wikidata.
      next({ "search" => [], "query" => { "search" => [] } }.to_json) if url == PlacePhotos::WIKIDATA
      raise "no debe pedirse" unless url == PlacePhotos::COMMONS
      query[:list] == "geosearch" ? NEARBY.to_json : images.to_json
    }) do
      get "/api/v1/layers/earthquakes/kermadec/photo"
    end
    assert_response :success
    photos = response.parsed_body.dig("data", "photos")
    # Por distancia; sin mapas, sin fotos sin licencia y sin hosts ajenos a Wikimedia.
    assert_equal ["https://upload.wikimedia.org/a.jpg", "https://upload.wikimedia.org/d.jpg"], photos.pluck("url")
    first = photos.first
    assert_equal "Wikimedia Commons", first["provider"]
    assert_equal "CC BY-SA 4.0", first["license"]
    assert_equal "Ana & Luis", first["author"]
    assert_equal "https://commons.wikimedia.org/wiki/User:Ana", first["author_url"]
    assert_equal 1.2, first["distance_km"]
    # La búsqueda usa las coordenadas (lat|lng), no el nombre, y se identifica ante Wikimedia.
    geosearch = calls.first
    assert_equal "-29.3|-177.8", geosearch[:query][:gscoord]
    assert_equal PlacePhotos::USER_AGENT, geosearch[:headers]
    refute calls.second[:query][:titles].include?("Mapa")
    refute calls.second[:query][:titles].include?("ISS043"), "las fotos desde la EEI no muestran el lugar"
    assert_equal "Kermadec Islands", calls.find { |c| c[:query][:action] == "wbsearchentities" }[:query][:search]
    assert calls.all? { |c| c[:headers] == PlacePhotos::USER_AGENT }
    assert_equal PlacePhotos::SOURCE, response.parsed_body.dig("meta", "source")
  ensure
    keys.each { |k| ENV[k] = previous[k] }
  end

  test "sin fotos junto al epicentro se usan las de la localidad de USGS que está a la distancia declarada" do
    keys = %w[PEXELS_API_KEY UNSPLASH_ACCESS_KEY]
    previous = ENV.to_h.slice(*keys)
    keys.each { |k| ENV[k] = nil }
    # Epicentro en el mar a 120 km de Kokopo (-4.35, 152.27): 1,0791° de latitud al sur.
    row = quake("png", 152.27, -5.4291)
    row["properties"]["place"] = "120 km S of Kokopo, Papua New Guinea"
    UsgsSyncService.ingest([row])
    point = ->(lat, lng) { { "mainsnak" => { "datavalue" => { "value" => { "latitude" => lat, "longitude" => lng } } } } }
    file = ->(name) { [{ "mainsnak" => { "datavalue" => { "value" => name } } }] }
    entities = { "entities" => {
      # Homónimo a 500 km con imagen: no coincide con los 120 km de USGS y se descarta.
      "Q2" => { "claims" => { "P625" => [point.(-0.9, 152.27)], "P18" => file.("Otro Kokopo.jpg") } },
      "Q1" => { "claims" => { "P625" => [point.(-4.35, 152.27)], "P18" => file.("Kokopo harbour.jpg") } },
      "Q3" => { "claims" => {} }
    } }
    local = { "query" => { "geosearch" => [
      { "title" => "File:Iguana de Rabaul.jpg", "lat" => -4.3, "lon" => 152.27 },
      { "title" => "File:Calle de Kokopo.jpg", "lat" => -4.36, "lon" => 152.27 },
      { "title" => "File:Desde la estación.jpg", "lat" => -4.35, "lon" => 152.27 }
    ] } }
    infos = { "query" => {
      "normalized" => [{ "from" => "File:Kokopo_harbour.jpg", "to" => "File:Kokopo harbour.jpg" }],
      "pages" => {
        "1" => image("File:Kokopo harbour.jpg", "https://upload.wikimedia.org/k.jpg", categories: "Kokopo|Harbours of Papua New Guinea"),
        "2" => image("File:Iguana de Rabaul.jpg", "https://upload.wikimedia.org/i.jpg", categories: "Media from iNaturalist|Iguanidae"),
        "3" => image("File:Calle de Kokopo.jpg", "https://upload.wikimedia.org/c.jpg", categories: "Streets in Kokopo"),
        "4" => image("File:Desde la estación.jpg", "https://upload.wikimedia.org/e.jpg", categories: "PD NASA|Kokopo"),
        "5" => image("File:Miniatura.jpg", "https://upload.wikimedia.org/m.jpg", original: 400)
      } } }
    searched = []
    with_http(lambda { |url, query: nil, **|
      if url == PlacePhotos::WIKIDATA
        searched << query
        next({ "search" => [{ "id" => "Q2" }, { "id" => "Q1" }] }.to_json) if query[:action] == "wbsearchentities"
        next({ "query" => { "search" => [{ "title" => "Q1" }, { "title" => "Q3" }] } }.to_json) if query[:list] == "search"
        next entities.to_json
      end
      next infos.to_json if query[:prop] == "imageinfo"
      # Junto al epicentro (en el mar) no hay fotos; junto a Kokopo sí.
      query[:gscoord].start_with?("-5.4291") ? { "query" => { "geosearch" => [] } }.to_json : local.to_json
    }) do
      get "/api/v1/layers/earthquakes/png/photo"
    end
    assert_response :success
    photos = response.parsed_body.dig("data", "photos")
    # Sin la iguana (iNaturalist) ni la imagen de la NASA; primero la imagen curada de Wikidata.
    assert_equal ["https://upload.wikimedia.org/k.jpg", "https://upload.wikimedia.org/c.jpg"], photos.pluck("url")
    assert_equal ["Kokopo"], photos.pluck("near").uniq
    assert_equal 120.0, photos.first["distance_km"]
    assert_equal 118.9, photos.second["distance_km"]
    assert_equal "Kokopo Papua New Guinea", searched.find { |q| q[:list] == "search" }[:srsearch]
    assert_equal "Q2|Q1|Q3", searched.find { |q| q[:action] == "wbgetentities" }[:ids]
  ensure
    keys.each { |k| ENV[k] = previous[k] }
  end

  test "si Commons falla y no hay respaldo no se cachea una lista vacía y se reintenta" do
    keys = %w[PEXELS_API_KEY UNSPLASH_ACCESS_KEY]
    previous = ENV.to_h.slice(*keys)
    keys.each { |k| ENV[k] = nil }
    UsgsSyncService.ingest([quake("busy", -71.3, -29.9)])
    images = infos
    with_http(->(*, **) { raise ProviderHttp::ResponseError, "HTTP 503" }) { get "/api/v1/layers/earthquakes/busy/photo" }
    assert_response :service_unavailable
    snapshot = ProviderSnapshot.find_by!(key: "photos:busy")
    assert_nil snapshot.fetched_at
    assert_equal "RuntimeError", snapshot.error
    travel 31.seconds do
      with_http(lambda { |url, query: nil, **| query[:list] == "geosearch" ? NEARBY.to_json : images.to_json }) do
        get "/api/v1/layers/earthquakes/busy/photo"
      end
    end
    assert_response :success
  ensure
    keys.each { |k| ENV[k] = previous[k] }
  end

  test "al sincronizar USGS se precargan las fotos de los sismos nuevos M 4,5+ una sola vez" do
    feed = { "features" => [quake("nuevo", -71.3, -29.9, mag: 5.2), quake("menor", -71.3, -29.9, mag: 3.1),
                            quake("antiguo", -71.3, -29.9, mag: 6.0, hours: 30)] }
    with_http(->(*, **) { feed.to_json }) do
      assert_enqueued_with(job: PrefetchPlacePhotosJob, args: ["nuevo"]) { UsgsSyncService.call }
    end
    assert_equal 1, enqueued_jobs.count { |j| j["job_class"] == "PrefetchPlacePhotosJob" }
    # La siguiente sincronización (cada 3 minutos) no vuelve a encolar el mismo sismo.
    clear_enqueued_jobs
    with_http(->(*, **) { feed.to_json }) { UsgsSyncService.call }
    assert_equal 0, enqueued_jobs.count { |j| j["job_class"] == "PrefetchPlacePhotosJob" }
    # El trabajo deja las fotos listas para la ficha.
    images = infos
    with_http(lambda { |url, query: nil, **| query[:list] == "geosearch" ? NEARBY.to_json : images.to_json }) do
      PrefetchPlacePhotosJob.perform_now("nuevo")
    end
    assert_equal 2, ProviderSnapshot.find_by!(key: "photos:nuevo").payload["photos"].size
  end

  test "en demostración no se precargan fotos ni se responde con fotos" do
    previous, ENV["AURA_DEMO"] = ENV["AURA_DEMO"], "1"
    UsgsSyncService.prefetch_photos([{ external_id: "x", magnitude: 7.0, occurred_at: Time.current }])
    assert_no_enqueued_jobs
  ensure
    ENV["AURA_DEMO"] = previous
  end
end
