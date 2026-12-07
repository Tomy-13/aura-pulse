class ProviderSnapshot < ApplicationRecord
  def self.fetch_data(key, ttl:, cooldown: 60.seconds, suspend_http: false)
    row = create_or_find_by!(key: key)
    row.with_lock do
      break if row.suspended? || row.fetched_at&.after?(ttl.ago) || row.attempted_at&.after?(cooldown.ago)
      row.attempted_at = Time.current
      begin
        row.payload = yield
        row.fetched_at = Time.current
        row.error = nil
      rescue StandardError => error
        row.error = error.class.name
        row.suspended = true if suspend_http && error.is_a?(ProviderHttp::ResponseError)
        Rails.logger.warn("provider=#{key} error=#{error.class}")
      end
      row.save!
    end
    row
  end

  def envelope(source, mode, ttl)
    status = if fetched_at.nil?
      "unavailable"
    elsif error.present? || suspended? || fetched_at < ttl.ago
      "stale"
    else
      "fresh"
    end
    { data: payload, meta: { source: source, mode: mode, status: status, fetched_at: fetched_at, demo: Observatory.demo? } }
  end
end
