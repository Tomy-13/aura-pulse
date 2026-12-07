class EarthquakeQuery
  FIELDS = %i[id external_id magnitude place coordinates occurred_at source_url]
  def self.serialize(row)
    { id: row.external_id, magnitude: row.magnitude&.to_f, place: row.place, coordinates: row.coordinates.map(&:to_f),
      depth_km: row.coordinates[2]&.to_f, occurred_at: row.occurred_at, url: row.source_url }
  end

  def initialize(params)
    @params = params
    @input = LayerParams.new(params)
  end

  def call
    finish = @input.time(:to, Observatory.now)
    start = @input.time(:from, finish - 7.days)
    raise ArgumentError, "Intervalo UTC inválido" unless finish > start && finish-start <= 366.days
    scope = Earthquake.where(occurred_at: start...finish).where("epicenter IS NOT NULL")
    scope = scope.where("magnitude >= ?", @input.number(:min_mag, -10..12, 4.5)) unless @params[:min_mag] == "all"
    if (country = @params[:country].presence)
      raise ArgumentError, "País inválido" unless country.is_a?(String) && country.match?(/\A[A-Z0-9]{3}\z/)
      scope = scope.where("EXISTS (SELECT 1 FROM countries WHERE id = ? AND ST_Covers(boundary,epicenter))", country)
    end
    if @params[:bbox].present?
      west,south,east,north = @input.bbox
      spans = west <= east ? [[west,east]] : [[west,180],[-180,east]]
      clauses = spans.map { "epicenter && ST_MakeEnvelope(?,?,?,?,4326)" }
      scope = scope.where(clauses.join(" OR "), *spans.flat_map { |a,b| [a,south,b,north] })
    end
    seconds = ((finish-start) / 24.0).ceil.clamp(1, 1.year.to_i)
    bucket = Arel.sql("floor((extract(epoch from occurred_at)-#{start.to_f})/#{seconds})::int")
    bins = scope.group(bucket).count
    timeline = 24.times.map { |i| { from: start + i*seconds, to: [start+(i+1)*seconds,finish].min, count: bins.fetch(i,0) } }.select { |b| b[:from] < finish }
    limit = Integer(@params.fetch(:limit, 100))
    raise ArgumentError, "Límite inválido" unless (1..500).cover?(limit)
    rows = scope.select(*FIELDS).order(occurred_at: :desc, id: :desc)
    if @params[:cursor].present?
      timestamp, id = JSON.parse(Base64.urlsafe_decode64(@params[:cursor]))
      rows = rows.where("(occurred_at, id) < (?, ?)", Time.iso8601(timestamp), Integer(id))
    end
    page = rows.limit(limit + 1).to_a
    more = page.size > limit
    page = page.first(limit)
    last = page.last
    cursor = Base64.urlsafe_encode64([last.occurred_at.iso8601(6),last.id].to_json) if more
    view = @params.fetch(:view, "points")
    raise ArgumentError, "Vista inválida" unless %w[points clusters epicenters].include?(view)
    if view == "epicenters"
      raise ArgumentError, "El mapa completo admite hasta 31 días" if finish - start > 31.days
      markers = scope.pluck(:external_id, Arel.sql("ST_X(epicenter)"), Arel.sql("ST_Y(epicenter)"), :magnitude)
                     .map { |id, x, y, mag| [id, x.round(4), y.round(4), mag&.to_f] }
    end
    groups = clusters(scope) if view == "clusters"
    snapshot = ProviderSnapshot.find_by(key: "usgs") || ProviderSnapshot.new
    meta = snapshot.envelope("USGS", "observed", 10.minutes)[:meta]
    coverage = Earthquake.pick(Arel.sql("min(occurred_at)"), Arel.sql("max(occurred_at)"))
    { data: { events: page.map { |r| self.class.serialize(r) }, clusters: groups, timeline: timeline, epicenters: markers },
      meta: meta.merge(total: bins.values.sum, returned: page.size, next_cursor: cursor, coverage: coverage, reference_time: Observatory.now) }
  rescue JSON::ParserError, TypeError
    raise ArgumentError, "Parámetro inválido"
  end

  private

  def clusters(scope)
    x = Arel.sql("floor(ST_X(epicenter)/8)")
    y = Arel.sql("floor(ST_Y(epicenter)/8)")
    scope.group(x,y).pluck(Arel.sql("avg(ST_X(epicenter)), avg(ST_Y(epicenter)), count(*), min(external_id)")).map do |lng,lat,count,id|
      { coordinates: [lng.to_f, lat.to_f], count: count, id: count == 1 ? id : nil }
    end
  end
end
