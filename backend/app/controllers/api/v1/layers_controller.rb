class Api::V1::LayersController < ApplicationController
  # Clima, aviones y vuelo aceptan coordenadas o hex libres: cada valor nuevo crea un snapshot y una
  # consulta al proveedor. El límite por IP (reenviada por el proxy de Vite) frena el recorrido masivo;
  # la app consulta aviones cada 8 s y clima al elegir un punto, muy por debajo de este tope.
  rate_limit to: 120, within: 1.minute, only: %i[weather aircraft flight],
             with: -> { render json: { error: { code: "rate_limit", message: "Demasiadas consultas: espera un minuto." } }, status: :too_many_requests }
  rescue_from ArgumentError, TypeError, Date::Error do |error|
    render json: { error: { code: "invalid_input", message: error.message } }, status: :bad_request
  end
  def countries
    rows = ActiveRecord::Base.connection.select_all("SELECT id,name,ST_AsGeoJSON(ST_ForcePolygonCW(boundary),5) AS shape FROM countries ORDER BY name")
    render json: { data: rows.map { |r| { type: "Feature", id: r["id"], properties: { name: r["name"] }, geometry: JSON.parse(r["shape"]) } }, meta: { source: "Natural Earth 5.1.2" } }
  end
  def earthquakes
    render json: EarthquakeQuery.new(params).call
  end
  def event
    row = Earthquake.select(*EarthquakeQuery::FIELDS).find_by(external_id: params[:external_id])
    return render json: { error: { code: "not_found", message: "Evento desconocido" } }, status: :not_found unless row
    snapshot = ProviderSnapshot.find_by(key: "usgs") || ProviderSnapshot.new
    render json: snapshot.envelope("USGS", "observed", 10.minutes).merge(data: EarthquakeQuery.serialize(row))
  end
  def event_details
    row = Earthquake.find_by(external_id: params[:external_id])
    return render json: { error: { code: "not_found", message: "Evento desconocido" } }, status: :not_found unless row
    body = QuakeDetails.new(row).call
    render json: body, status: body.dig(:meta, :status) == "unavailable" ? :service_unavailable : :ok
  end
  # Fotos del lugar: Wikimedia Commons por coordenadas (sin claves) y Pexels/Unsplash como
  # respaldo. En demostración los sismos son sintéticos y no hay foto; si no se encuentra
  # ninguna, la ficha se muestra sin ella.
  def event_photo
    row = Earthquake.find_by(external_id: params[:external_id])
    return render json: { error: { code: "not_found", message: "Evento desconocido" } }, status: :not_found unless row
    if Observatory.demo?
      return render json: { data: nil, meta: { source: PlacePhotos::SOURCE, status: "unavailable", demo: true } }, status: :service_unavailable
    end
    body = PlacePhotos.new(row).call.envelope(PlacePhotos::SOURCE, "reference", 12.hours)
    photos = body[:data] && (body[:data]["photos"] || body[:data][:photos])
    body[:meta][:status] = "unavailable" if photos.blank?
    render json: body, status: body.dig(:meta, :status) == "unavailable" ? :service_unavailable : :ok
  end
  # Contornos de intensidad de ShakeMap para el mapa del sismo.
  def event_shakemap
    row = Earthquake.find_by(external_id: params[:external_id])
    return render json: { error: { code: "not_found", message: "Evento desconocido" } }, status: :not_found unless row
    body = QuakeShakemap.new(row).call
    render json: body, status: body.dig(:meta, :status) == "unavailable" ? :service_unavailable : :ok
  end
  %i[weather iss aircraft imagery flight faults].each do |action|
    define_method(action) do
      body = EarthLayers.new(params).public_send(action)
      render json: body, status: body.dig(:meta,:status) == "unavailable" ? :service_unavailable : :ok
    end
  end
end
