# Fotografías del lugar de un sismo. Pexels es la fuente principal y Unsplash el respaldo.
# Las claves se leen solo en el servidor (PEXELS_API_KEY, UNSPLASH_ACCESS_KEY) y nunca llegan al navegador.
class PlacePhotos
  LIMIT = 3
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

  def initialize(place)
    @query = self.class.query(place)
  end

  def call
    ProviderSnapshot.fetch_data("photos:#{@query.downcase}", ttl: 12.hours, cooldown: 30.seconds) do
      found = pexels
      found = unsplash if found.blank?
      { query: @query, photos: found || [] }
    end
  end

  private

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
