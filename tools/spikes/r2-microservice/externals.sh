# Sourced by build.sh and probe-externals.sh: the optional packages @nestjs/microservices needs externalized
# in a non-compile bundle (measured by probe-externals.sh). @nestjs/microservices itself stays bundled.
r2_externals=(
  -e @grpc/grpc-js -e @nats-io/transport-node -e "@nestjs/websockets/*"
  -e amqp-connection-manager -e amqplib -e class-transformer -e class-validator
  -e ioredis -e kafkajs -e mqtt
)
