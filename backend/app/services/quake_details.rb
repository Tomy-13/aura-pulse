# Ficha ampliada de un sismo: producto USGS (ShakeMap, "Did You Feel It?", PAGER, tsunami, ciudades
# cercanas, resumen tectónico) más la secuencia sísmica del archivo local (réplicas y sismos previos).
class QuakeDetails
  DETAIL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/detail/%s.geojson"
  USGS_HOST = "earthquake.usgs.gov"
  RADIUS_KM = 150
  MMI_NAMES = { 1 => "No sentido", 2 => "Muy débil", 3 => "Débil", 4 => "Leve", 5 => "Moderado", 6 => "Fuerte",
                7 => "Muy fuerte", 8 => "Severo", 9 => "Violento", 10 => "Extremo" }.freeze

  def initialize(row)
    @row = row
  end

  def call
    snapshot = ProviderSnapshot.fetch_data("#{Observatory.demo? ? 'demo:' : ''}quake:#{@row.external_id}", ttl: 30.minutes, cooldown: 30.seconds) do
      Observatory.demo? ? demo : usgs
    end
    snapshot.envelope("USGS", "observed", 30.minutes).tap { |body| body[:data] = body[:data]&.merge(sequence: sequence) }
  end

  private

  def usgs
    feature = JSON.parse(ProviderHttp.read(format(DETAIL, @row.external_id)))
    properties = feature.fetch("properties")
    products = properties["products"] || {}
    mmi = properties["mmi"]&.to_f
    {
      magnitude_type: properties["magType"], status: properties["status"], significance: properties["sig"],
      stations: properties["nst"], gap_deg: properties["gap"], rms: properties["rms"],
      shaking: mmi && { mmi: mmi.round(1), name: MMI_NAMES[mmi.round.clamp(1, 10)] },
      felt: { reports: properties["felt"], cdi: properties["cdi"]&.to_f },
      pager_alert: properties["alert"], tsunami: properties["tsunami"].to_i == 1,
      intensity_image: content_url(products, "shakemap", "download/intensity.jpg"),
      nearby_cities: cities(content_url(products, "nearby-cities", "nearby-cities.json")),
      tectonic_summary: tectonic(products)
    }
  end

  # Los productos traen su contenido por URL o, si es pequeño, en línea.
  def content(products, type, name)
    products.dig(type, 0, "contents", name)
  end

  def content_url(products, type, name)
    url = content(products, type, name)&.dig("url")
    url if url.to_s.start_with?("https://#{USGS_HOST}/")
  end

  def cities(url)
    return [] unless url
    JSON.parse(ProviderHttp.read(url)).first(5).filter_map do |city|
      next unless city["name"].present? && city["distance"]
      { name: city["name"], distance_km: city["distance"].to_f.round, direction: city["direction"], population: city["population"]&.to_i }
    end
  rescue StandardError
    []
  end

  def tectonic(products)
    entry = content(products, "tectonic-summary", "tectonic-summary.inc.html")
    html = entry&.dig("bytes")
    html ||= ProviderHttp.read(entry["url"]) if entry&.dig("url").to_s.start_with?("https://#{USGS_HOST}/")
    return unless html
    text = html.gsub(/<[^>]*>/, " ").gsub(/&nbsp;/, " ").gsub(/&amp;/, "&").squish
    text.truncate(1200, separator: " ").presence
  rescue StandardError
    nil
  end

  # Datos determinísticos de la demostración: se derivan de la magnitud y no representan eventos reales.
  def demo
    magnitude = @row.magnitude.to_f
    mmi = [[magnitude * 1.1, 1].max, 9].min
    place = @row.place.to_s
    { magnitude_type: "mww", status: "reviewed", significance: (magnitude**3).round, stations: 40 + (magnitude * 10).round,
      gap_deg: 60, rms: 0.8,
      shaking: { mmi: mmi.round(1), name: MMI_NAMES[mmi.round.clamp(1, 10)] },
      felt: { reports: ((magnitude - 3) * 120).round.clamp(0, 4000), cdi: [mmi - 0.8, 1].max.round(1) },
      pager_alert: magnitude >= 7 ? "orange" : "green", tsunami: magnitude >= 7.5,
      intensity_image: nil,
      nearby_cities: [{ name: place.split(",").first, distance_km: 12, direction: "N", population: nil }],
      tectonic_summary: nil }
  end

  # Réplicas (7 días posteriores) y sismos previos (30 días anteriores) en un radio de 150 km, del archivo local.
  def sequence
    lng, lat = @row.coordinates.first(2).map(&:to_f)
    origin = "ST_SetSRID(ST_MakePoint(#{lng}, #{lat}), 4326)::geography"
    distance = "ST_Distance(epicenter::geography, #{origin})"
    rows = Earthquake.where("epicenter IS NOT NULL AND external_id <> ?", @row.external_id)
                     .where(occurred_at: (@row.occurred_at - 30.days)...(@row.occurred_at + 7.days))
                     .where("ST_DWithin(epicenter::geography, #{origin}, ?)", RADIUS_KM * 1000)
                     .order(:occurred_at)
                     .pluck(:external_id, :magnitude, :place, :occurred_at, Arel.sql(distance))
                     .map { |id, mag, place, at, meters| { id: id, magnitude: mag&.to_f, place: place, occurred_at: at, distance_km: (meters / 1000.0).round, after: at >= @row.occurred_at } }
    before, after = rows.partition { |r| !r[:after] }
    strongest = ->(list) { list.max_by { |r| r[:magnitude] || -99 }&.except(:after) }
    days = Array.new(7) { |i| after.count { |r| ((r[:occurred_at] - @row.occurred_at) / 1.day).floor == i } }
    { radius_km: RADIUS_KM,
      before: { count: before.size, strongest: strongest.(before) },
      after: { count: after.size, strongest: strongest.(after), per_day: days,
               recent: after.first(8).map { |r| r.except(:after).merge(hours_after: ((r[:occurred_at] - @row.occurred_at) / 1.hour).round(1)) } } }
  end
end
