class UsgsSyncService
  FEED = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_month.geojson"
  HOURLY = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson"
  CATALOG = "https://earthquake.usgs.gov/fdsnws/event/1/query"
  # Sismos que reciben fotos del lugar precargadas al llegar (los recientes y notables).
  PHOTO_MAGNITUDE = 4.5
  PHOTO_WINDOW = 1.day

  def self.call
    state = ProviderSnapshot.create_or_find_by!(key: "usgs")
    state.with_lock do
      last_full = state.payload&.fetch("full_month_at", nil)
      need_month = last_full.nil? || Time.iso8601(last_full) < 1.day.ago || state.fetched_at.nil? || state.fetched_at < 50.minutes.ago
      body = Observatory.demo? ? Rails.root.join("data/demo-earthquakes.json").read : ProviderHttp.read(need_month ? FEED : HOURLY)
      rows = ingest(JSON.parse(body).fetch("features"))
      prefetch_photos(rows)
      state.update!(payload: { full_month_at: need_month ? Time.current.iso8601 : last_full }, fetched_at: Time.current, error: nil)
    end
  rescue StandardError => error
    state&.update!(error: error.class.name)
    raise
  end

  def self.backfill(first, last)
    raise ArgumentError, "Intervalo máximo de 31 días" unless (0..30).cover?((last-first).to_i)
    (first..last).each do |day|
      checkpoint = ProviderSnapshot.create_or_find_by!(key: "history:#{day}")
      next if checkpoint.fetched_at
      offset = 1
      loop do
        query = { format: "geojson", starttime: day.iso8601, endtime: (day+1).iso8601, minmagnitude: 4.5, orderby: "time-asc", limit: 1000, offset: offset }
        batch = JSON.parse(ProviderHttp.read(CATALOG, query: query)).fetch("features")
        ingest(batch)
        break if batch.size < 1000
        offset += batch.size
      end
      checkpoint.update!(fetched_at: Time.current)
    end
  end

  def self.ingest(features)
    rows = features.filter_map do |feature|
      properties = feature.fetch("properties")
      next if properties["type"].present? && properties["type"] != "earthquake"
      id = feature.fetch("id").to_s
      coords = feature.fetch("geometry").fetch("coordinates").map { |value| Float(value) }
      next unless id.present? && coords.size == 3 && coords.all?(&:finite?) && (-180..180).cover?(coords[0]) && (-90..90).cover?(coords[1])
      magnitude = properties["mag"].nil? ? nil : Float(properties["mag"])
      next if magnitude && !magnitude.finite?
      { external_id: id, place: properties["place"].presence || "Ubicación sin nombre", magnitude: magnitude,
        coordinates: coords, occurred_at: Time.at(Integer(properties.fetch("time")) / 1000.0),
        source_updated_at: Time.at(Integer(properties["updated"] || properties.fetch("time")) / 1000.0),
        source_url: properties["url"].to_s.start_with?("https://earthquake.usgs.gov/") ? properties["url"] : nil, continent: "Global" }
    rescue KeyError, ArgumentError, TypeError, NoMethodError
      nil
    end
    raise ArgumentError, "El proveedor devolvió una colección sin eventos válidos" if rows.empty? && features.any?
    rows = rows.group_by { |r| r[:external_id] }.values.map { |group| group.max_by { |r| r[:source_updated_at] } }
    columns = %w[place magnitude coordinates occurred_at source_updated_at source_url]
    updates = columns.map { |name| "#{name}=EXCLUDED.#{name}" }.join(",")
    sql = "#{updates},updated_at=CURRENT_TIMESTAMP WHERE earthquakes.source_updated_at IS NULL OR EXCLUDED.source_updated_at > earthquakes.source_updated_at"
    Earthquake.upsert_all(rows, unique_by: :external_id, on_duplicate: Arel.sql(sql)) unless rows.empty?
    rows
  end

  # Encola la búsqueda de fotos de los sismos nuevos M 4,5+ de las últimas 24 horas, separados
  # 5 s entre sí. El registro del snapshot se crea al encolar: las sincronizaciones siguientes
  # (cada 3 minutos) no vuelven a encolar el mismo sismo. La importación histórica no precarga.
  def self.prefetch_photos(rows)
    return if Observatory.demo?
    recent = rows.select { |r| r[:magnitude].to_f >= PHOTO_MAGNITUDE && r[:occurred_at] > PHOTO_WINDOW.ago }
    known = ProviderSnapshot.where(key: recent.map { |r| "photos:#{r[:external_id]}" }).pluck(:key)
    fresh = recent.reject { |r| known.include?("photos:#{r[:external_id]}") }
    fresh.each_with_index do |r, i|
      ProviderSnapshot.create_or_find_by!(key: "photos:#{r[:external_id]}")
      PrefetchPlacePhotosJob.set(wait: (i * 5).seconds).perform_later(r[:external_id])
    end
  end
end
