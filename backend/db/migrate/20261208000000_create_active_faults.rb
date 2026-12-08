class CreateActiveFaults < ActiveRecord::Migration[8.1]
  def up
    execute <<~SQL
      CREATE TABLE active_faults (
        id bigserial PRIMARY KEY,
        catalog_id text,
        name text,
        slip_type text,
        net_slip_rate text,
        geom geometry(LineString,4326) NOT NULL
      );
      CREATE INDEX active_faults_geom ON active_faults USING gist(geom);
    SQL
  end

  def down
    drop_table :active_faults
  end
end
