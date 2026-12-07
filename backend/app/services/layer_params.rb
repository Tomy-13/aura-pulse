class LayerParams
  def initialize(params)
    @params = params
  end

  def number(key, range, default = nil)
    raw = @params[key].presence || default
    value = Float(raw, exception: false)
    raise ArgumentError, "#{key} fuera de rango" unless value && range.cover?(value)
    value
  end

  def time(key, fallback)
    @params[key].present? ? Time.iso8601(@params[key]).utc : fallback
  end

  def bbox
    return [-180, -90, 180, 90] unless @params[:bbox].present?
    raise ArgumentError, "bbox inválida" unless @params[:bbox].is_a?(String)
    values = @params[:bbox].split(",").map { |s| Float(s) }
    west, south, east, north = values
    valid = values.size == 4 && [west,east].all? { |v| (-180..180).cover?(v) } && [south,north].all? { |v| (-90..90).cover?(v) } && south < north
    raise ArgumentError, "bbox inválida" unless valid
    values
  end
end
