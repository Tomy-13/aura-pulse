# Precarga las fotos del lugar de un sismo recién ingerido, para que la ficha las muestre al
# instante. El resultado queda en ProviderSnapshot ("photos:<id>"), que también usa la ficha.
class PrefetchPlacePhotosJob < ApplicationJob
  queue_as :default

  def perform(external_id)
    row = Earthquake.find_by(external_id: external_id)
    PlacePhotos.new(row).call if row
  end
end
