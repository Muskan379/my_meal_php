FROM php:8.3-cli-alpine

RUN apk add --no-cache --virtual .build-deps $PHPIZE_DEPS openssl-dev curl-dev \
    && pecl install mongodb \
    && docker-php-ext-enable mongodb \
    && apk del .build-deps \
    && apk add --no-cache libstdc++ openssl curl

WORKDIR /app

COPY api ./api
COPY config ./config
COPY public ./public
COPY router.php ./router.php
COPY .env.example ./.env.example

ENV APP_ENV=production
ENV PORT=8000

EXPOSE 8000

CMD ["sh", "-c", "php -S 0.0.0.0:${PORT:-8000} router.php"]
