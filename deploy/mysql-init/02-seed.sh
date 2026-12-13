#!/bin/sh
# First start only: load the attractions. --force skips the old ALTER TABLE at the end of
# update_seed_data.sql, whose columns schema.sql already has.
mysql -uroot -p"$MYSQL_ROOT_PASSWORD" --force < /seed/update_seed_data.sql
