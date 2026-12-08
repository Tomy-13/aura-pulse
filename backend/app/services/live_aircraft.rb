# Tráfico aéreo en vivo de redes ADS-B comunitarias (sin clave). Ambos proveedores devuelven el
# formato v2 de ADS-B Exchange; si el primero falla se consulta el segundo.
module LiveAircraft
  PROVIDERS = [
    ["adsb.fi", "https://opendata.adsb.fi/api/v2"],
    ["adsb.lol", "https://api.adsb.lol/v2"]
  ].freeze
  MAX_RADIUS_NM = 250
  MAX_AIRCRAFT = 500
  FEET = 0.3048
  KNOT_KMH = 1.852
  HEX = /\A[0-9a-f]{6}\z/i

  # Círculo (lat, lng, millas náuticas, millas necesarias) que cubre la región. Se cuantiza para que regiones
  # parecidas compartan la misma consulta en caché.
  def self.circle(bbox)
    west, south, east, north = bbox
    east += 360 if east < west
    lat = (south + north) / 2.0
    lng = ((west + east) / 2.0 + 540) % 360 - 180
    half_lat = (north - south) / 2.0 * 60
    half_lng = (east - west) / 2.0 * Math.cos(lat * Math::PI / 180) * 60
    needed = (Math.hypot(half_lat, half_lng) / 10.0).ceil * 10
    [(lat * 2).round / 2.0, (lng * 2).round / 2.0, needed.clamp(20, MAX_RADIUS_NM), needed]
  end

  def self.snapshot(bbox)
    lat, lng, radius, = circle(bbox)
    ProviderSnapshot.fetch_data("aircraft:#{lat}:#{lng}:#{radius}", ttl: 8.seconds, cooldown: 5.seconds) do
      errors = []
      found = nil
      PROVIDERS.each do |name, base|
        begin
          body = JSON.parse(ProviderHttp.read("#{base}/lat/#{lat}/lon/#{lng}/dist/#{radius}"))
          list = body["ac"] || body["aircraft"]
          raise ProviderHttp::ResponseError, "Respuesta sin aviones" unless list.is_a?(Array)
          found = { provider: name, aircraft: normalize_all(list, Time.current) }
          break
        rescue StandardError => error
          errors << "#{name}: #{error.class}"
        end
      end
      raise ProviderHttp::ResponseError, errors.join(", ") unless found
      found
    end
  end

  def self.normalize_all(list, now)
    rows = list.filter_map { |raw| normalize(raw, now) }
    rows.reject { |r| r[:on_ground] }.sort_by { |r| -r[:altitude_m] }.first(MAX_AIRCRAFT)
  end

  def self.normalize(raw, now)
    return unless raw.is_a?(Hash) && raw["hex"].to_s.match?(HEX)
    lat, lng = raw["lat"], raw["lon"]
    return unless lat.is_a?(Numeric) && lng.is_a?(Numeric) && lat.abs <= 90 && lng.abs <= 180
    on_ground = raw["alt_baro"] == "ground"
    altitude_ft = [raw["alt_baro"], raw["alt_geom"]].find { |v| v.is_a?(Numeric) } || 0
    track = [raw["track"], raw["true_heading"], raw["mag_heading"]].find { |v| v.is_a?(Numeric) }
    return unless track || on_ground
    speed = raw["gs"].is_a?(Numeric) ? raw["gs"] : nil
    rate = [raw["baro_rate"], raw["geom_rate"]].find { |v| v.is_a?(Numeric) }
    emergency = raw["emergency"].to_s
    {
      id: raw["hex"].downcase, callsign: raw["flight"].to_s.strip.presence, registration: raw["r"].presence,
      type: raw["t"].presence, type_description: raw["desc"].presence, category: raw["category"].presence,
      coordinates: [lng.round(5), lat.round(5)], heading_deg: (track || 0).to_f.round(1),
      altitude_m: (altitude_ft * FEET).round, speed_kmh: speed && (speed * KNOT_KMH).round,
      vertical_rate_fpm: rate&.round, squawk: raw["squawk"].to_s.match?(/\A[0-7]{4}\z/) ? raw["squawk"] : nil,
      emergency: emergency.empty? || emergency == "none" ? nil : emergency, on_ground: on_ground,
      at: (now - raw["seen_pos"].to_f).utc.iso8601(3), source: "live"
    }
  end

  def self.within(rows, bbox)
    west, south, east, north = bbox
    rows.select do |row|
      lng, lat = row.fetch("coordinates")
      inside = west <= east ? lng.between?(west, east) : lng >= west || lng <= east
      inside && lat.between?(south, north)
    end
  end
end
