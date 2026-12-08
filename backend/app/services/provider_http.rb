require "net/http"
class ProviderHttp
  class ResponseError < StandardError; end
  def self.read(url, query: nil, message: nil, token: nil, headers: nil)
    uri = URI(url)
    uri.query = URI.encode_www_form(query) if query
    request = message ? Net::HTTP::Post.new(uri) : Net::HTTP::Get.new(uri)
    if message
      request["Content-Type"] = "application/json"
      request["Authorization"] = "Bearer #{token}"
      request.body = message.to_json
    end
    headers&.each { |name, value| request[name] = value }
    response = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", open_timeout: 4, read_timeout: 12, max_retries: 0) { |http| http.request(request) }
    raise ResponseError, "HTTP #{response.code}" unless response.code == "200"
    response.body
  end
end
