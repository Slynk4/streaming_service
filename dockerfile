FROM php:8.2-apache

RUN a2enmod headers
RUN a2enmod rewrite

COPY server/config.conf /etc/apache2/conf-available/config.conf

RUN a2enconf config

RUN docker-php-ext-install pdo pdo_mysql

