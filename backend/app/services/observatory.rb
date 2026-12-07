module Observatory
  DEMO_TIME = Time.utc(2026, 12, 7, 12)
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
          INSERT INTO countries VALUES (#{id},#{name},ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(#{geometry}),4326)),3)))
          ON CONFLICT(id) DO UPDATE SET name=excluded.name,boundary=excluded.boundary
        SQL
      end
    end
  end
end
