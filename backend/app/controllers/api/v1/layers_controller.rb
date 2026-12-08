class Api::V1::LayersController < ApplicationController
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
  %i[weather iss aircraft imagery flight].each do |action|
    define_method(action) do
      body = EarthLayers.new(params).public_send(action)
      render json: body, status: body.dig(:meta,:status) == "unavailable" ? :service_unavailable : :ok
    end
  end
end
