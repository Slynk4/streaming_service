FROM php:8.2-apache
RUN a2enmod headers
RUN a2enmod rewrite
RUN a2enmod ssl
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
COPY server/config.conf /etc/apache2/conf-available/config.conf
RUN a2enconf config
RUN docker-php-ext-install pdo pdo_mysql
# PHP upload limits for large video files
RUN { \
    echo "upload_max_filesize=12G"; \
    echo "post_max_size=12G"; \
    echo "max_execution_time=1200"; \
    echo "max_input_time=1200"; \
    echo "memory_limit=512M"; \
  } > /usr/local/etc/php/conf.d/uploads.ini