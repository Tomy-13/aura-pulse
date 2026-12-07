class SyncEarthquakesJob < ApplicationJob
  queue_as :default
  retry_on Net::OpenTimeout, Net::ReadTimeout, SocketError, Errno::ECONNRESET, ProviderHttp::ResponseError, wait: :polynomially_longer, attempts: 3
  def perform
    UsgsSyncService.call
  end
end
