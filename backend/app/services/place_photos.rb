# Fotografías del lugar de un sismo, que puede ocurrir en cualquier punto del planeta.
# 1. Wikimedia Commons: fotos geolocalizadas a menos de 10 km del epicentro (sin claves; cada
#    una con su licencia libre y su autor). Buscar por coordenadas evita fotos genéricas de
#    nombres como "Pacífico sur".
# 2. Respaldo por nombre del lugar: Pexels y luego Unsplash, solo si hay claves. Las claves se
#    leen solo en el servidor (PEXELS_API_KEY, UNSPLASH_ACCESS_KEY) y nunca llegan al navegador.
class PlacePhotos
  LIMIT = 3
  SOURCE = "Wikimedia Commons · Pexels · Unsplash"
  COMMONS = "https://commons.wikimedia.org/w/api.php"
  COMMONS_RADIUS_M = 10_000
  # Wikimedia exige identificar al cliente: https://meta.wikimedia.org/wiki/User-Agent_policy
  USER_AGENT = { "User-Agent" => "AuraPulse/1.0 (observatorio de sismos)" }.freeze
  # Mapas, diagramas y escudos no son fotos del lugar.
  NOT_A_PHOTO = /\b(map|mapa|plano|diagram|logo|flag|bandera|escudo|coat of arms|chart)\b/i
  PEXELS = "https://api.pexels.com/v1/search"
  UNSPLASH = "https://api.unsplash.com/search/photos"
  UTM = { utm_source: "aura_pulse", utm_medium: "referral" }.freeze

  def self.configured?
    ENV["PEXELS_API_KEY"].present? || ENV["UNSPLASH_ACCESS_KEY"].present?
  end

  # "10 km SW of Coquimbo, Chile" -> "Coquimbo, Chile"
  def self.query(place)
    place.to_s.sub(/\A\s*\d+(\.\d+)?\s*km\s+[NSEW]{1,3}\s+of\s+/i, "").strip
  end

  def initialize(row)
    @row = row
    @query = self.class.query(row.place)
    @lng, @lat = row.coordinates.first(2).map(&:to_f)
  end

  def call
    ProviderSnapshot.fetch_data("photos:#{@row.external_id}", ttl: 12.hours, cooldown: 30.seconds) do
      nearby = commons
      found = nearby.presence || pexels.presence || unsplash.presence
      # Si Commons falló (no es lo mismo que no tener fotos) y no hay respaldo, no se guarda una
      # lista vacía durante 12 horas: el error queda registrado y se reintenta tras el cooldown.
      raise "Wikimedia Commons no respondió" if nearby.nil? && found.blank?
      { query: @query, photos: found || [] }
    end
  end

  private

  def commons
    near = JSON.parse(ProviderHttp.read(COMMONS, headers: USER_AGENT, query: {
      action: "query", list: "geosearch", gscoord: "#{@lat}|#{@lng}", gsradius: COMMONS_RADIUS_M,
      gsnamespace: 6, gslimit: 30, format: "json"
    }))
    hits = (near.dig("query", "geosearch") || []).reject { |h| h["title"].to_s.match?(NOT_A_PHOTO) }.first(15)
    return [] if hits.empty?
    info = JSON.parse(ProviderHttp.read(COMMONS, headers: USER_AGENT, query: {
      action: "query", titles: hits.map { |h| h["title"] }.join("|"), prop: "imageinfo",
      iiprop: "url|extmetadata|mime", iiurlwidth: 1280, format: "json"
    }))
    pages = (info.dig("query", "pages") || {}).values.index_by { |p| p["title"] }
    # El orden de geosearch es por distancia: las fotos más cercanas al epicentro primero.
    hits.filter_map { |hit| commons_photo(hit, pages.dig(hit["title"], "imageinfo", 0)) }.first(LIMIT)
  rescue StandardError
    nil
  end

  def commons_photo(hit, image)
    return unless image && %w[image/jpeg image/png].include?(image["mime"]) && image["thumbwidth"].to_i >= 640
    meta = image["extmetadata"] || {}
    license = meta.dig("LicenseShortName", "value").presence
    url, page = image["thumburl"], image["descriptionurl"]
    return unless license && (https_host?(url, "upload.wikimedia.org") || https_host?(url, "thumb.wikimedia.org")) &&
                  https_host?(page, "commons.wikimedia.org")
    artist = meta.dig("Artist", "value").to_s
    author_url = artist[/href="([^"]+)"/, 1]
    license_url = meta.dig("LicenseUrl", "value")
    { provider: "Wikimedia Commons", url: url, width: image["thumbwidth"], height: image["thumbheight"],
      alt: plain(meta.dig("ObjectName", "value")).presence || hit["title"].delete_prefix("File:").sub(/\.\w+\z/, ""),
      author: plain(artist).presence, author_url: (author_url if author_url.to_s.start_with?("https://")),
      page_url: page, license: license, license_url: (license_url if license_url.to_s.start_with?("https://")),
      distance_km: (hit["dist"].to_f / 1000).round(1) }
  end

  def plain(html)
    html.to_s.gsub(/<[^>]*>/, " ").gsub("&amp;", "&").squish.truncate(120)
  end

  def pexels
    key = ENV["PEXELS_API_KEY"].presence or return
    body = JSON.parse(ProviderHttp.read(PEXELS, query: { query: @query, per_page: LIMIT, orientation: "landscape" }, headers: { "Authorization" => key }))
    body.fetch("photos").filter_map do |p|
      url = p.dig("src", "large")
      next unless https_host?(url, "images.pexels.com") && https_host?(p["url"], "www.pexels.com")
      { provider: "Pexels", url: url, width: p["width"], height: p["height"], alt: p["alt"].presence || @query,
        author: p["photographer"], author_url: p["photographer_url"], page_url: p["url"], color: p["avg_color"] }
    end
  end

  def unsplash
    key = ENV["UNSPLASH_ACCESS_KEY"].presence or return
    auth = { "Authorization" => "Client-ID #{key}" }
    body = JSON.parse(ProviderHttp.read(UNSPLASH, query: { query: @query, per_page: LIMIT, orientation: "landscape" }, headers: auth))
    photos = body.fetch("results").filter_map do |p|
      url = p.dig("urls", "regular")
      page = p.dig("links", "html")
      next unless https_host?(url, "images.unsplash.com") && https_host?(page, "unsplash.com")
      { provider: "Unsplash", url: url, width: p["width"], height: p["height"], alt: p["alt_description"].presence || @query,
        author: p.dig("user", "name"), author_url: tagged(p.dig("user", "links", "html")), page_url: tagged(page),
        color: p["color"], download: p.dig("links", "download_location") }
    end
    track_download(photos.first, auth)
    photos.each { |p| p.delete(:download) }
  end

  # Unsplash exige avisar cuando una foto se usa: se notifica la que se muestra primero.
  def track_download(photo, auth)
    location = photo&.dig(:download)
    ProviderHttp.read(location, headers: auth) if https_host?(location, "api.unsplash.com")
  rescue StandardError
    nil
  end

  def tagged(url)
    return unless https_host?(url, "unsplash.com")
    "#{url}?#{UTM.to_query}"
  end

  def https_host?(url, host)
    uri = URI.parse(url.to_s)
    uri.scheme == "https" && uri.host == host
  rescue URI::InvalidURIError
    false
  end
end
