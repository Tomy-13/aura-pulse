class Api::V1::ContextController < ApplicationController
  def show
    render json: { demo: Observatory.demo?, now: Observatory.now }
  end
end
