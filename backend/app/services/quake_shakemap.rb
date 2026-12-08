# Contornos de intensidad (MMI) del producto ShakeMap de USGS para un sismo: el archivo
# download/cont_mmi.json, con el valor, las unidades y el color oficial de cada isolínea.
# En demostración los sismos son sintéticos y no tienen ShakeMap: la capa queda indisponible.
class QuakeShakemap
  CONTOURS = "download/cont_mmi.json"

  def initialize(row)
    @row = row
  end

  def call
    unless Observatory.demo?
      snapshot = ProviderSnapshot.fetch_data("shakemap:#{@row.external_id}", ttl: 6.hours, cooldown: 30.seconds) { contours }
      return snapshot.envelope("USGS ShakeMap", "modeled", 6.hours) if snapshot.payload
    end
    { data: nil, meta: { source: "USGS ShakeMap", mode: "modeled", status: "unavailable", fetched_at: nil, demo: Observatory.demo? } }
  end

  private

  def contours
    feature = JSON.parse(ProviderHttp.read(format(QuakeDetails::DETAIL, @row.external_id)))
    url = feature.dig("properties", "products", "shakemap", 0, "contents", CONTOURS, "url")
    raise "Sin ShakeMap" unless url.to_s.start_with?("https://#{QuakeDetails::USGS_HOST}/")
    collection = JSON.parse(ProviderHttp.read(url))
    features = collection.fetch("features").filter_map do |f|
      value = f.dig("properties", "value")
      next unless value.is_a?(Numeric) && %w[LineString MultiLineString].include?(f.dig("geometry", "type"))
      { type: "Feature", geometry: f["geometry"],
        properties: { mmi: value, color: f.dig("properties", "color").to_s[/\A#\h{6}\z/] } }
    end
    { type: "FeatureCollection", features: features }
  end
end
