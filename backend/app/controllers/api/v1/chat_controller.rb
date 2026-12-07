class Api::V1::ChatController < ApplicationController
  rate_limit to: 10, within: 1.minute, only: :create, with: -> { render json: { error: {code: "rate_limit", message: "Espera un minuto."} }, status: :too_many_requests }
  def status
    render json: { enabled: configured? }
  end

  def create
    return failure("disabled","Chat sin configurar",:service_unavailable) unless configured?
    message = params[:message]
    return failure("invalid_input","Mensaje inválido",:bad_request) unless message.is_a?(String) && message.strip.length.between?(1,2000)
    url = ENV.fetch("FLOWISE_URL").delete_suffix("/") + "/api/v1/prediction/" + ERB::Util.url_encode(ENV.fetch("FLOWISE_CHATFLOW_ID"))
    data = JSON.parse(ProviderHttp.read(url, message: { question: message }, token: ENV.fetch("FLOWISE_API_KEY")))
    render json: { data: { answer: data.fetch("text") } }
  rescue ProviderHttp::ResponseError, JSON::ParserError, KeyError, IOError, SystemCallError, Timeout::Error, SocketError
    failure("upstream","Chat temporalmente indisponible",:bad_gateway)
  end

  private
  def configured?
    %w[FLOWISE_URL FLOWISE_CHATFLOW_ID FLOWISE_API_KEY].all? { |key| ENV[key].present? }
  end
  def failure(code,message,status)
    render json: { error: {code: code,message: message} }, status: status
  end
end
