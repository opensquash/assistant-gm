set shell := ["bash", "-euo", "pipefail", "-c"]

default:
  @just --list

demo:
  bun run demo

init handle:
  bun run src/cli.ts init --handle {{handle}}

sync:
  bun run sync

serve:
  bun run serve

mcp:
  bun run mcp

typecheck:
  bun run typecheck

test:
  bun test

verify: typecheck test demo

container-build:
  docker build -t assistant-gm:local .
