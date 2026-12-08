Rails.application.routes.draw do
  namespace :api do
    namespace :v1 do
      resources :earthquakes, only: [:index] do
        get :search, on: :collection
      end
      get "countries", to: "layers#countries"
      get "context", to: "context#show"
      get "layers/earthquakes/:external_id", to: "layers#event"
      get "layers/aircraft/:hex", to: "layers#flight"
      %w[earthquakes weather imagery iss aircraft].each { |layer| get "layers/#{layer}", to: "layers##{layer}" }
      get "chat", to: "chat#status"
      post "chat", to: "chat#create"
    end
  end
  get "up" => "rails/health#show", as: :rails_health_check
end
