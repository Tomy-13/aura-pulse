class Earthquake < ApplicationRecord
  # PostGIS predicates and projections use SQL in EarthquakeQuery.
  self.ignored_columns += ["epicenter"]
end
