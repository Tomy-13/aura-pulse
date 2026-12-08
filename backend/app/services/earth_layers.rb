require "csv"
class EarthLayers

  def initialize(params)
    @params = params
    @input = LayerParams.new(params)
  end

  def weather
    lat = @input.number(:lat, -90..90).round(2)
    lng = @input.number(:lng, -180..180).round(2)
    snapshot = ProviderSnapshot.fetch_data(key("weather:#{lat}:#{lng}"), ttl: 30.minutes) do
      if Observatory.demo?
        demo_weather(lat,lng)
      else
        hourly = "temperature_2m,precipitation,wind_speed_10m"
        response = JSON.parse(ProviderHttp.read("https://api.open-meteo.com/v1/forecast", query: {
          latitude: lat, longitude: lng, hourly: hourly, forecast_days: 2, timezone: "UTC", timeformat: "unixtime"
        }))
        series = response.fetch("hourly")
        samples = series.fetch("time").each_with_index.filter_map do |t,i|
          next if t < Time.current.to_i - 1.hour.to_i
          { time: Time.at(t).utc.iso8601, temperature: series.fetch("temperature_2m")[i],
            rain: series.fetch("precipitation")[i], wind: series.fetch("wind_speed_10m")[i] }
        end
        raise "Empty forecast" if samples.empty?
        { lat: response.fetch("latitude"), lng: response.fetch("longitude"), hours: samples.first(24), units: {temperature: "°C", rain: "mm", wind: "km/h"} }
      end
    end
    snapshot.envelope("Open-Meteo", "forecast", 30.minutes)
  end

  def iss
    snapshot = ProviderSnapshot.fetch_data(key("iss:25544"), ttl: 2.hours, cooldown: 2.hours, suspend_http: true) do
      csv = if Observatory.demo?
        Rails.root.join("data/demo-iss.csv").read
      else
        ProviderHttp.read("https://celestrak.org/NORAD/elements/gp.php", query: { CATNR: 25544, FORMAT: "CSV" })
      end
      omm = CSV.parse(csv, headers: true).first.to_h
      raise "Invalid ISS record" unless omm.fetch("NORAD_CAT_ID") == "25544" && Float(omm.fetch("MEAN_MOTION")) > 0
      epoch = Time.iso8601(omm.fetch("EPOCH").delete_suffix("Z") + "Z")
      { omm: omm, epoch: epoch.utc.iso8601 }
    end
    snapshot.envelope("CelesTrak", "estimated", 2.hours)
  end

  def aircraft
    bbox = @input.bbox
    time = @input.time(:at, Observatory.now)
    unless Observatory.demo?
      snapshot = LiveAircraft.snapshot(bbox)
      # Con una lectura reciente se sirve tráfico real; si los proveedores fallan se vuelve a la simulación.
      if snapshot.payload.present? && snapshot.fetched_at&.after?(2.minutes.ago)
        body = snapshot.envelope(snapshot.payload.fetch("provider"), "live", 15.seconds)
        # Los proveedores cubren hasta 250 mn: en regiones mayores solo se ve el tráfico del centro.
        body[:meta][:partial] = LiveAircraft.circle(bbox).last > LiveAircraft::MAX_RADIUS_NM
        return body.merge(data: LiveAircraft.within(snapshot.payload.fetch("aircraft"), bbox))
      end
    end
    { data: SimulatedAircraft.positions(bbox,time), meta: { source: "Aura Pulse", status: "fresh", mode: "simulated", simulated_at: time, fetched_at: nil, demo: Observatory.demo? } }
  end

  # Ficha de un avión: modelo y fotografía (por matrícula ICAO) y ruta del indicativo, de adsbdb.com.
  def flight
    hex = @params[:hex].to_s.downcase
    raise ArgumentError, "hex inválido" unless hex.match?(LiveAircraft::HEX)
    callsign = @params[:callsign].to_s.upcase.presence
    raise ArgumentError, "indicativo inválido" if callsign && !callsign.match?(/\A[A-Z0-9]{2,8}\z/)
    return { data: { hex: hex, aircraft: nil, route: nil }, meta: { source: "adsbdb.com", mode: "demo", status: "fresh", fetched_at: nil, demo: true } } if Observatory.demo?
    aircraft = AircraftDirectory.aircraft(hex).presence
    route = callsign && AircraftDirectory.route(callsign).presence
    status = aircraft.nil? && route.nil? ? "unavailable" : "fresh"
    { data: { hex: hex, aircraft: aircraft, route: route }, meta: { source: "adsbdb.com", mode: "reference", status: status, fetched_at: Time.current, demo: false } }
  end

  FAULT_LIMIT = 3000
  # Fallas activas de GEM (importadas en PostGIS) que cruzan la caja pedida. Funciona sin red.
  # La tasa de deslizamiento de GEM es la tupla "(más probable, mín, máx)" en mm/año.
  def faults
    west, south, east, north = @input.bbox
    spans = west <= east ? [[west, east]] : [[west, 180], [-180, east]]
    db = ActiveRecord::Base.connection
    box = spans.map { |w, e| "geom && ST_MakeEnvelope(#{[w, south, e, north].map { |v| db.quote(v) }.join(',')},4326)" }.join(" OR ")
    rows = db.select_all("SELECT name, slip_type, net_slip_rate, ST_AsGeoJSON(geom,4) AS shape FROM active_faults WHERE #{box} LIMIT #{FAULT_LIMIT + 1}").to_a
    features = rows.first(FAULT_LIMIT).map do |r|
      rate = Float(r["net_slip_rate"].to_s[/\A\(([^,)]*)/, 1], exception: false)
      { type: "Feature", geometry: JSON.parse(r["shape"]),
        properties: { name: r["name"], slip_type: r["slip_type"], slip_rate_mm_yr: rate } }
    end
    { data: { type: "FeatureCollection", features: features },
      meta: { source: "GEM Global Active Faults Database (Styron y Pagani, 2020)", mode: "reference", status: "fresh",
              fetched_at: nil, total: features.size, truncated: rows.size > FAULT_LIMIT, demo: Observatory.demo? } }
  end

  private

  def key(value)
    Observatory.demo? ? "demo:#{value}" : value
  end

  def demo_weather(lat,lng)
    hours = 24.times.map { |i| {time: (Observatory.now+i.hours).iso8601, temperature: (17+6*Math.sin(i/4.0)).round(1), rain: i%8==0 ? 0.6 : 0, wind: 10+i%7} }
    { lat: lat, lng: lng, hours: hours, units: {temperature: "°C", rain: "mm", wind: "km/h"} }
  end
end
