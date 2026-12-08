namespace :aura do
  task prepare: :environment do
    kind = Observatory.demo? ? "demo" : "live"
    mode = ProviderSnapshot.create_or_find_by!(key: "dataset")
    mode.with_lock do
      existing = mode.payload&.fetch("kind", nil)
      existing ||= "live" if Earthquake.where.not("external_id LIKE ?", "demo-%").exists?
      abort "Este volumen contiene datos #{existing}. Usa un proyecto Compose independiente para #{kind}." if existing && existing != kind
      mode.update!(payload: {kind: kind})
    end
    db = ActiveRecord::Base.connection
    unless db.data_source_exists?("solid_queue_jobs")
      load Rails.root.join("db/queue_schema.rb")
    end
    Observatory.import_countries
    Observatory.import_faults
    UsgsSyncService.call if Observatory.demo?
    SyncEarthquakesJob.perform_later unless Observatory.demo?
  end

  desc "Importa un intervalo UTC de hasta 31 días desde el catálogo USGS"
  task history: :environment do
    abort "El catálogo histórico requiere un volumen en modo real." if Observatory.demo?
    UsgsSyncService.backfill(Date.iso8601(ENV.fetch("FROM")), Date.iso8601(ENV.fetch("TO")))
  end
end
