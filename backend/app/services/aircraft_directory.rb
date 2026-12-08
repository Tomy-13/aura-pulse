# Datos de referencia de un avión (adsbdb.com). Se consultan solo para el vuelo seleccionado y
# se guardan en caché: el modelo cambia muy poco y las rutas se repiten durante el día.
module AircraftDirectory
  BASE = "https://api.adsbdb.com/v0"

  def self.aircraft(hex)
    snapshot = ProviderSnapshot.fetch_data("adsbdb:aircraft:#{hex}", ttl: 7.days, cooldown: 5.minutes) { lookup("aircraft/#{hex}", "aircraft") }
    snapshot.payload
  end

  def self.route(callsign)
    snapshot = ProviderSnapshot.fetch_data("adsbdb:route:#{callsign}", ttl: 6.hours, cooldown: 5.minutes) { lookup("callsign/#{callsign}", "flightroute") }
    snapshot.payload
  end

  def self.lookup(path, field)
    body = JSON.parse(ProviderHttp.read("#{BASE}/#{path}"))
    value = body.fetch("response")
    # Un registro desconocido responde 404; aquí se guarda vacío para no repetir la consulta.
    value.is_a?(Hash) ? value.fetch(field) : {}
  rescue ProviderHttp::ResponseError => error
    raise unless error.message == "HTTP 404"
    {}
  end
end
