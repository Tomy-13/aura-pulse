module Observatory
  DEMO_TIME = Time.utc(2026, 12, 7, 12)
  # ST_MakeValid puede dejar astillas casi sin área; la parte real más pequeña de Natural Earth 1:110m mide 0,06 grados².
  MIN_PART_AREA = 0.001
  def self.demo?
    ENV["AURA_DEMO"] == "1"
  end

  def self.now
    demo? ? DEMO_TIME : Time.current
  end

  def self.import_countries
    db = ActiveRecord::Base.connection
    features = JSON.parse(Rails.root.join("data/countries.geojson").read)["features"]
    db.transaction do
      features.each do |feature|
        properties = feature.fetch("properties")
        id = db.quote(properties.fetch("ADM0_A3"))
        name = db.quote(properties.fetch("NAME_ES"))
        geometry = db.quote(feature.fetch("geometry").to_json)
        db.execute(<<~SQL)
          INSERT INTO countries VALUES (#{id},#{name},(
            SELECT ST_ForcePolygonCW(ST_Multi(ST_Collect(part.geom)))
            FROM ST_Dump(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(#{geometry}),4326)),3)) AS part
            WHERE ST_Area(part.geom) >= #{MIN_PART_AREA}))
          ON CONFLICT(id) DO UPDATE SET name=excluded.name,boundary=excluded.boundary
        SQL
      end
    end
  end

  # GEM Global Active Faults Database (Styron y Pagani, 2020), CC BY-SA 4.0.
  # Se reemplaza el catálogo completo: 13.696 trazas, sin líneas degeneradas.
  def self.import_faults
    db = ActiveRecord::Base.connection
    features = JSON.parse(Zlib::GzipReader.open(Rails.root.join("data/gem-active-faults.geojson.gz"), &:read))["features"]
    db.transaction do
      db.execute("TRUNCATE active_faults")
      # Lotes de 500 trazas: cada consulta es pequeña aunque el catálogo pese 10 MB.
      features.select { |f| f.dig("geometry", "type") == "LineString" }.each_slice(500) do |batch|
        values = batch.map do |f|
          p = f.fetch("properties")
          geometry = db.quote(f.fetch("geometry").to_json)
          "(#{db.quote(p["catalog_id"])},#{db.quote(p["name"].presence)},#{db.quote(p["slip_type"])}," \
            "#{db.quote(p["net_slip_rate"])},ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(#{geometry}),4326)))"
        end
        db.execute("INSERT INTO active_faults (catalog_id,name,slip_type,net_slip_rate,geom) VALUES #{values.join(",")}")
      end
      db.execute("DELETE FROM active_faults WHERE ST_NPoints(geom) < 2")
    end
  end
end
