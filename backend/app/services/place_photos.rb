# Fotografías del lugar de un sismo, que puede ocurrir en cualquier punto del planeta.
# 1. Wikimedia Commons: fotos geolocalizadas a menos de 10 km del epicentro (sin claves; cada
#    una con su licencia libre y su autor). Buscar por coordenadas evita fotos genéricas de
#    nombres como "Pacífico sur".
# 2. Si faltan (sismos en el mar o en zonas remotas), la localidad de referencia de USGS
#    ("120 km SSW of Kokopo"): Wikidata da sus coordenadas y su imagen curada (P18), y Commons
#    las fotos a menos de 10 km de ella. Entre homónimos se elige el que está a la distancia
#    que declara USGS. Cada foto informa su distancia real al epicentro y la localidad.
# 3. Respaldo por nombre del lugar: Pexels y luego Unsplash, solo si hay claves. Las claves se
#    leen solo en el servidor (PEXELS_API_KEY, UNSPLASH_ACCESS_KEY) y nunca llegan al navegador.
class PlacePhotos
  LIMIT = 3
  SOURCE = "Wikimedia Commons · Wikidata · Pexels · Unsplash"
  COMMONS = "https://commons.wikimedia.org/w/api.php"
  WIKIDATA = "https://www.wikidata.org/w/api.php"
  COMMONS_RADIUS_M = 10_000
  # Radio medio terrestre (IUGG), para la distancia de gran círculo.
  EARTH_RADIUS_KM = 6371.0088
  # Sin distancia declarada ("Fiji region"), la localidad debe estar a menos de esto.
  REGION_MAX_KM = 400
  # Wikimedia exige identificar al cliente con un contacto: sin él, el límite es de 10 consultas
  # por minuto; con él, 200 (https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits).
  # Tomy eligió la URL pública del repositorio como contacto (2026-12-08).
  USER_AGENT = { "User-Agent" => "AuraPulseBot/1.0 (https://github.com/Tomy-13/aura-pulse)" }.freeze
  # Mapas, diagramas y escudos no son fotos del lugar.
  NOT_A_PHOTO = /\b(map|mapa|plano|diagram|logo|flag|bandera|escudo|coat of arms|chart|locator|location)\b/i
  # Fotos tomadas desde el espacio (tripulaciones de la EEI o del transbordador): Commons las
  # geolocaliza en el punto bajo la nave, pero no muestran el lugar.
  FROM_SPACE = /\bISS\d{3}-E-\d+|\bSTS-?\d{2,3}[A-Z]?-|\b(view of (the )?earth|earth from (the )?(iss|space)|from the international space station|FIRMS|MODIS|Landsat|Sentinel-\d|satellite image)\b/i
  SPACE_AUTHOR = /Earth Science and Remote Sensing Unit|Johnson Space Center|Image Science and Analysis Laboratory/i
  # Categorías de Commons: primero las vistas del lugar; al final especies, comida y objetos,
  # que están geolocalizados pero no muestran la zona.
  PLACE_VIEW = /landscape|panorama|view|street|road|town|city|village|beach|coast|harbou?r|port\b|bay\b|mountain|volcano|river|lake|island|aerial|skyline|church|mosque|temple|building|square|plaza|market/i
  NOT_THE_PLACE = /flora|fauna|plants?\b|animals|insects|birds|reptiles|amphibians|fish(es)?\b|fungi|species|specimens|taxon|pollen|food|cuisine|dishes|products|objects|equipment|people of|portraits/i
  # Observaciones biológicas (iNaturalist, GBIF): fotos de un organismo, no del lugar.
  BIODIVERSITY = /iNaturalist|GBIF|Observation\.org|Pl@ntNet/i
  # Imágenes de la NASA en Commons: casi siempre tomadas desde órbita.
  SPACE_CATEGORY = /PD NASA|Photographs by astronauts|Images from the International Space Station|ISS Expedition/i
  # Ancho mínimo del original: una miniatura ampliada a 1280 px se ve borrosa.
  MIN_WIDTH = 800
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

  # "120 km SSW of Kokopo, Papua New Guinea" -> { name: "Kokopo", region: "Papua New Guinea", km: 120.0 }
  # "south of the Fiji Islands" -> { name: "Fiji Islands", region: nil, km: nil }
  def self.reference(place)
    km = place.to_s[/\A\s*(\d+(?:\.\d+)?)\s*km\s+[NSEW]{1,3}\s+of\s+/i, 1]&.to_f
    name, *rest = query(place).split(",").map(&:strip)
    name = name.to_s.sub(/\A(?:(?:north|south|east|west|central)(?:ern)?\s+)+(?:of\s+)?(?:the\s+)?/i, "")
                .sub(/\s+region\z/i, "").strip
    { name: name.presence, region: rest.last.presence, km: km }
  end

  def self.distance_km(lat1, lng1, lat2, lng2)
    r = Math::PI / 180
    a = Math.sin((lat2 - lat1) * r / 2)**2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lng2 - lng1) * r / 2)**2
    (2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a))).round(1)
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

  # nil si Commons falló; [] si no hay fotos válidas.
  def commons
    photos = commons_photos(geosearch(@lat, @lng))
    return photos.first(LIMIT) if photos.size >= LIMIT
    place = locality or return photos
    hits = geosearch(place[:lat], place[:lng]).map { |h| h.merge(near: place[:name]) }
    hits.unshift({ "title" => "File:#{place[:image]}", "lat" => place[:lat], "lon" => place[:lng], near: place[:name] }) if place[:image]
    seen = photos.map { |p| p[:page_url] }
    (photos + commons_photos(hits).reject { |p| seen.include?(p[:page_url]) }).first(LIMIT)
  rescue StandardError => error
    Rails.logger.warn("provider=photos:#{@row.external_id} commons error=#{error.class} #{error.message.to_s[0, 80]}")
    nil
  end

  # Archivos geolocalizados a menos de 10 km de un punto, del más cercano al más lejano.
  def geosearch(lat, lng)
    body = JSON.parse(wikimedia(COMMONS, action: "query", list: "geosearch", gscoord: "#{lat}|#{lng}",
                                         gsradius: COMMONS_RADIUS_M, gsnamespace: 6, gslimit: 30, format: "json"))
    (body.dig("query", "geosearch") || []).reject { |h| h["title"].to_s.match?(NOT_A_PHOTO) || h["title"].to_s.match?(FROM_SPACE) }.first(15)
  end

  def commons_photos(hits)
    return [] if hits.empty?
    info = JSON.parse(wikimedia(COMMONS, action: "query", titles: hits.map { |h| h["title"] }.join("|"),
                                         prop: "imageinfo", iiprop: "url|extmetadata|mime|size", iiurlwidth: 1280, format: "json"))
    # Commons normaliza los títulos ("File:Kokopo_x.png" -> "File:Kokopo x.png").
    renamed = (info.dig("query", "normalized") || []).to_h { |n| [n["from"], n["to"]] }
    pages = (info.dig("query", "pages") || {}).values.index_by { |p| p["title"] }
    photos = hits.filter_map { |hit| commons_photo(hit, pages.dig(renamed.fetch(hit["title"], hit["title"]), "imageinfo", 0)) }
    # Orden estable: a igual relevancia se conserva el orden por distancia.
    photos.each_with_index.sort_by { |photo, i| [-photo[:relevance], i] }.map { |photo, _| photo.except(:relevance) }
  end

  def commons_photo(hit, image)
    return unless image && %w[image/jpeg image/png].include?(image["mime"]) && image["width"].to_i >= MIN_WIDTH
    meta = image["extmetadata"] || {}
    license = meta.dig("LicenseShortName", "value").presence
    url, page = image["thumburl"], image["descriptionurl"]
    return unless license && (https_host?(url, "upload.wikimedia.org") || https_host?(url, "thumb.wikimedia.org")) &&
                  https_host?(page, "commons.wikimedia.org")
    artist = meta.dig("Artist", "value").to_s
    name = plain(meta.dig("ObjectName", "value"))
    return if plain(artist).match?(SPACE_AUTHOR) || name.match?(FROM_SPACE) || name.match?(NOT_A_PHOTO)
    categories = meta.dig("Categories", "value").to_s
    return if categories.match?(BIODIVERSITY) || categories.match?(SPACE_CATEGORY)
    relevance = (categories.match?(PLACE_VIEW) ? 1 : 0) - (categories.match?(NOT_THE_PLACE) ? 2 : 0)
    author_url = artist[/href="([^"]+)"/, 1]
    license_url = meta.dig("LicenseUrl", "value")
    { provider: "Wikimedia Commons", url: url, width: image["thumbwidth"], height: image["thumbheight"],
      alt: name.presence || hit["title"].delete_prefix("File:").sub(/\.\w+\z/, ""),
      author: plain(artist).presence, author_url: (author_url if author_url.to_s.start_with?("https://")),
      page_url: page, license: license, license_url: (license_url if license_url.to_s.start_with?("https://")),
      distance_km: self.class.distance_km(@lat, @lng, hit["lat"].to_f, hit["lon"].to_f), near: hit[:near],
      relevance: relevance }
  end

  # Localidad de referencia de USGS en Wikidata: coordenadas (P625) e imagen curada (P18).
  def locality
    ref = self.class.reference(@row.place)
    return unless ref[:name]
    # Por etiqueta ("Kokopo" encuentra la ciudad) y por texto con el país ("Camargo Bolivia"
    # descarta los Camargo de México y España): la distancia decide entre todos.
    labelled = JSON.parse(wikimedia(WIKIDATA, action: "wbsearchentities", search: ref[:name], language: "en",
                                              type: "item", limit: 8, format: "json"))
    texted = JSON.parse(wikimedia(WIKIDATA, action: "query", list: "search", srnamespace: 0, srlimit: 8, format: "json",
                                            srsearch: [ref[:name], ref[:region]].compact.join(" ")))
    ids = ((labelled["search"] || []).map { |r| r["id"] } + (texted.dig("query", "search") || []).map { |r| r["title"] })
          .grep(/\AQ\d+\z/).uniq.first(16)
    return if ids.empty?
    entities = JSON.parse(wikimedia(WIKIDATA, action: "wbgetentities", ids: ids.join("|"), props: "claims",
                                              format: "json"))["entities"] || {}
    places = ids.filter_map do |id|
      claims = entities.dig(id, "claims") || {}
      point = claims.dig("P625", 0, "mainsnak", "datavalue", "value") or next
      lat, lng = point["latitude"].to_f, point["longitude"].to_f
      distance = self.class.distance_km(@lat, @lng, lat, lng)
      # USGS declara a qué distancia está la localidad: entre homónimos vale el que coincide.
      error = ref[:km] ? (distance - ref[:km]).abs : 0
      next if ref[:km] ? error > [25, ref[:km] * 0.25].max : distance > REGION_MAX_KM
      image = claims.dig("P18", 0, "mainsnak", "datavalue", "value")
      { name: ref[:name], lat: lat, lng: lng, image: (image if image.is_a?(String)), error: error }
    end
    # Manda la coincidencia con la distancia de USGS; una imagen curada solo desempata (10 km).
    places.min_by { |p| p[:error] + (p[:image] ? 0 : 10) }
  end

  # Wikimedia pide a los clientes consultar en serie y sin ráfagas: las consultas de este
  # proceso pasan de a una, con al menos SPACING segundos entre ellas (200 por minuto = 0,3 s).
  SPACING = 0.35
  GATE = Mutex.new
  class << self
    attr_accessor :last_request_at
  end

  def wikimedia(url, **query)
    GATE.synchronize do
      wait = SPACING - (Process.clock_gettime(Process::CLOCK_MONOTONIC) - (self.class.last_request_at || -SPACING))
      sleep(wait) if wait.positive?
      ProviderHttp.read(url, headers: USER_AGENT, query: query)
    ensure
      self.class.last_request_at = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    end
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
