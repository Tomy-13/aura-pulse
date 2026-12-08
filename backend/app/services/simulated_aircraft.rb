module SimulatedAircraft
  def self.positions(bbox, time)
    west,south,east,north = bbox
    # Vuelo de demostración sobre circuitos globales estables independientemente del encuadre.
    seconds = time.to_i % 86400
    240.times.filter_map do |i|
      center_lat = i.zero? ? -33.4 : (i * 37 % 150)-75
      center_lng = i.zero? ? -70.6 : (i * 107 % 360)-180
      angle = 2*Math::PI*seconds/7200 + i
      lat = center_lat + 2*Math.sin(angle)
      lng = (center_lng + 2*Math.cos(angle) + 540)%360-180
      inside = west <= east ? lng.between?(west,east) : lng >= west || lng <= east
      next unless inside && lat.between?(south,north)
      { id: format("SIM-%03d",i+1), coordinates: [lng,lat], heading_deg: (Math.atan2(-Math.sin(angle)*Math.cos(lat*Math::PI/180),Math.cos(angle))*180/Math::PI+360)%360, altitude_m: 8700 + i%12*150, at: time, source: "simulated" }
    end
  end
end
