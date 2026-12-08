Rails.application.routes.draw do
  namespace :api do
    namespace :v1 do
      resources :earthquakes, only: [:index] do
        get :search, on: :collection
      end
      get "countries", to: "layers#countries"
      get "context", to: "context#show"
      get "layers/earthquakes/:external_id", to: "layers#event"
      get "layers/earthquakes/:external_id/details", to: "layers#event_details"
      get "layers/earthquakes/:external_id/photo", to: "layers#event_photo"
      get "layers/earthquakes/:external_id/shakemap", to: "layers#event_shakemap"
      get "layers/aircraft/:hex", to: "layers#flight"
      %w[earthquakes weather imagery iss aircraft faults].each { |layer| get "layers/#{layer}", to: "layers##{layer}" }
      get "chat", to: "chat#status"
      post "chat", to: "chat#create"
    end
  end
  get "up" => "rails/health#show", as: :rails_health_check
end
