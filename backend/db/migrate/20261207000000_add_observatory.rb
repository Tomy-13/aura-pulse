class AddObservatory < ActiveRecord::Migration[8.1]
  def up
    enable_extension "postgis"
    add_column :earthquakes, :source_updated_at, :datetime
    add_column :earthquakes, :source_url, :text
    execute "ALTER TABLE earthquakes ADD COLUMN epicenter geometry(Point,4326)"
    execute <<~SQL
      CREATE FUNCTION set_epicenter() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        NEW.epicenter := CASE WHEN NEW.coordinates[1] BETWEEN -180 AND 180 AND NEW.coordinates[2] BETWEEN -90 AND 90
          THEN ST_SetSRID(ST_MakePoint(NEW.coordinates[1], NEW.coordinates[2]),4326) END;
        RETURN NEW;
      END $$;
      CREATE TRIGGER set_epicenter BEFORE INSERT OR UPDATE OF coordinates ON earthquakes FOR EACH ROW EXECUTE FUNCTION set_epicenter();
      CREATE TABLE countries (id text PRIMARY KEY, name text NOT NULL, boundary geometry(MultiPolygon,4326) NOT NULL);
      CREATE INDEX countries_boundary ON countries USING gist(boundary);
    SQL
    Class.new(ActiveRecord::Base) { self.table_name = "earthquakes" }.in_batches(of: 500) { |batch| batch.update_all("coordinates = coordinates") }
    execute "CREATE INDEX earthquakes_epicenter ON earthquakes USING gist(epicenter)"
    add_index :earthquakes, [:occurred_at, :id]
    create_table :provider_snapshots do |t|
      t.string :key, null: false
      t.jsonb :payload
      t.datetime :fetched_at
      t.datetime :attempted_at
      t.boolean :suspended, null: false, default: false
      t.string :error
    end
    add_index :provider_snapshots, :key, unique: true
  end
end
