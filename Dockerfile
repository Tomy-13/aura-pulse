# syntax=docker/dockerfile:1
# Imagen de producción: Rails sirve la API y el frontend compilado desde el mismo origen.
# Compose sigue usando backend/Dockerfile y frontend/Dockerfile para desarrollo.
#   docker build -t aura-pulse .
#   docker run -p 8080:80 -e DATABASE_URL=… -e SECRET_KEY_BASE=… aura-pulse

ARG RUBY_VERSION=3.2.2

FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM docker.io/library/ruby:$RUBY_VERSION-slim AS base
WORKDIR /rails
RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y curl libjemalloc2 libvips postgresql-client && \
    ln -s /usr/lib/$(uname -m)-linux-gnu/libjemalloc.so.2 /usr/local/lib/libjemalloc.so && \
    rm -rf /var/lib/apt/lists /var/cache/apt/archives
ENV RAILS_ENV="production" \
    BUNDLE_DEPLOYMENT="1" \
    BUNDLE_PATH="/usr/local/bundle" \
    BUNDLE_WITHOUT="development:test" \
    LD_PRELOAD="/usr/local/lib/libjemalloc.so"

FROM base AS build
RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y build-essential git libpq-dev libyaml-dev pkg-config && \
    rm -rf /var/lib/apt/lists /var/cache/apt/archives
COPY backend/vendor/* ./vendor/
COPY backend/Gemfile backend/Gemfile.lock ./
RUN bundle install && \
    rm -rf ~/.bundle/ "${BUNDLE_PATH}"/ruby/*/cache "${BUNDLE_PATH}"/ruby/*/bundler/gems/*/.git && \
    bundle exec bootsnap precompile -j 1 --gemfile
COPY backend/ ./
COPY --from=frontend /app/dist/ ./public/
RUN bundle exec bootsnap precompile -j 1 app/ lib/

FROM base
RUN groupadd --system --gid 1000 rails && \
    useradd rails --uid 1000 --gid 1000 --create-home --shell /bin/bash
USER 1000:1000
COPY --chown=rails:rails --from=build "${BUNDLE_PATH}" "${BUNDLE_PATH}"
COPY --chown=rails:rails --from=build /rails /rails

# El job de sismos corre dentro de Puma: un solo proceso basta para el plan gratuito.
ENV SOLID_QUEUE_IN_PUMA="1"
EXPOSE 80
# Prepara la base y los datos (países, fallas y primera sincronización USGS) y arranca Thruster.
# Thruster escucha en $PORT (lo define la plataforma; 80 por defecto) y reenvía a Puma.
CMD ["bash", "-ec", "bin/rails db:prepare aura:prepare && HTTP_PORT=${PORT:-80} exec bin/thrust bin/rails server"]
