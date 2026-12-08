# Running in a container (Docker or Podman)

Clear A11Y has two container images:

- **The CLI image** runs `clear-a11y connect`, the local engine for the [Chrome extension](extension.md). It can also run any other `clear-a11y` command.
- **The server image** runs the [self-hosted API server](self-hosting.md) and its scan workers.

Both images work with **Docker** and with **Podman**, and you can use whichever you have ([ADR 0029](adr/0029-container-runtimes.md)). They are the same images: you can build with one and run with the other. Each step below shows both commands. Most differences are a flag or two, and the [table at the end](#where-docker-and-podman-differ) lists all of them.

If you have Podman's `docker` alias installed (the `podman-docker` package), you are running Podman, so use the Podman commands.

Both images are based on the Playwright image for the workspace's Playwright version, so the browsers are already inside. The program runs as a non-root user called `pwuser`.

## Build the images

Run these from the repository root.

**Docker:**

```sh
docker build -f apps/cli/Dockerfile -t clear-a11y/cli .
docker build -f apps/server/Dockerfile -t clear-a11y/server .
```

**Podman:**

```sh
podman build --format docker --ignorefile apps/cli/Dockerfile.dockerignore -f apps/cli/Dockerfile -t clear-a11y/cli .
podman build --format docker --ignorefile apps/server/Dockerfile.dockerignore -f apps/server/Dockerfile -t clear-a11y/server .
```

The two extra Podman flags matter:

- `--format docker` keeps the server's health check. Podman builds OCI images by default, and the OCI format has no place for a health check, so Podman drops it with only a warning.
- `--ignorefile` makes sure the build leaves out `node_modules`, `.git`, `.env` files and saved logins. Recent Podman finds the ignore file on its own; older versions (Podman 4) may not, and would copy all of them into the build.

From a checkout with dependencies installed, the Nx targets run the same commands. They tag the image `:local`:

```sh
pnpm nx run cli:docker-build      # or: pnpm nx run cli:podman-build
pnpm nx run server:docker-build   # or: pnpm nx run server:podman-build
```

On macOS and Windows, Podman runs containers in a virtual machine: run `podman machine init` and `podman machine start` once before building. The machine's default size (2 GB of memory) is enough to build both images.

## The Chrome extension's local engine (CLI image)

The local engine saves each scan to `/data/extension` inside the container. Pick where that folder lives.

**Option 1: a named volume.** The simplest, and the same in both runtimes. Scans stay in the volume, not in a folder you can open.

```sh
docker run --rm -it -p 127.0.0.1:7341:7341 -v clear-a11y-data:/data clear-a11y/cli
podman run --rm -it -p 127.0.0.1:7341:7341 -v clear-a11y-data:/data clear-a11y/cli
```

**Option 2: a folder on your computer.** Create the folder first. If it is missing, the runtime creates it owned by root and saving fails.

```sh
mkdir -p .clear-a11y
```

Docker:

```sh
docker run --rm -it -p 127.0.0.1:7341:7341 --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD/.clear-a11y:/data" clear-a11y/cli
```

Podman:

```sh
podman run --rm -it -p 127.0.0.1:7341:7341 --userns=keep-id --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD/.clear-a11y:/data:Z" clear-a11y/cli
```

Both commands run the program as you instead of `pwuser`, so it can write into your folder and the saved scans belong to you. `-e HOME=/tmp` gives the browser a writable home folder, because your user has none inside the image. Podman needs two more things:

- `--userns=keep-id`: rootless Podman maps your user to root inside the container, so your user ID inside the container would be a different user on your computer. `keep-id` keeps your ID the same on both sides.
- `:Z` on the volume: on Linux with SELinux (Fedora, RHEL, CentOS), it labels the folder so the container may use it. Elsewhere it does nothing.

If saving fails anyway, the scan still finishes and shows its results in the extension panel; the engine prints a warning that the report was not saved.

**Keep `127.0.0.1:` in `-p`.** Inside the container the engine listens on all of the container's addresses (the image sets `CLEAR_A11Y_CONTAINER=1`), and the `127.0.0.1:` prefix is what keeps the port off your network. Without it, other computers on your network could reach the pairing screen. The terminal prints a note about listening on all interfaces inside the container; that is expected.

**Local dev servers.** In a container, interactive checks can't reach a dev server on your computer's `localhost`: the hidden browser runs inside the container, and there `localhost` is the container itself. Read-only checks still work on those pages, because they run on your real tab through the extension. To run interactive checks on a local dev server, run `connect` from your clone instead (see [From your clone](extension.md#from-your-clone)).

**Other commands.** The image's entry point is the `clear-a11y` CLI, so you can run a one-off scan too. The JSON report goes to your terminal; `--out` points the report folder at a place the non-root user can write:

```sh
docker run --rm clear-a11y/cli scan https://example.com/ --out /tmp/clear-a11y --json > report.json
podman run --rm clear-a11y/cli scan https://example.com/ --out /tmp/clear-a11y --json > report.json
```

## The API server (server image)

### One container

```sh
docker run -d --name clear-a11y -p 3000:3000 \
  -e CLEAR_A11Y_TOKEN="$(openssl rand -hex 24)" \
  -e ALLOWED_TARGETS=https://staging.example.com \
  -v clear-a11y-data:/data \
  clear-a11y/server
```

For Podman, replace `docker` with `podman`; nothing else changes. The image sets `HOST=0.0.0.0`, so `CLEAR_A11Y_TOKEN` is required. Settings, endpoints and the security model are in the [server API reference](../apps/server/README.md) and [Self-hosting](self-hosting.md).

### Check its health

The image has a health check on `/health` (when built as above).

```sh
docker inspect --format '{{.State.Health.Status}}' clear-a11y   # healthy
podman healthcheck run clear-a11y && echo healthy
```

Docker runs the check every 30 seconds by itself. Podman runs it on a timer through systemd. Where systemd is missing (some CI runners, WSL without systemd), the status stays at `starting` until you run `podman healthcheck run`; the server works the same either way.

### With Redis and more workers

Put Redis and the server on one network, so the server can reach Redis by its container name. This works the same in both runtimes; for Podman, replace `docker` with `podman`.

```sh
docker network create clear-a11y
docker run -d --name redis --network clear-a11y docker.io/library/redis:7
docker run -d --name clear-a11y --network clear-a11y -p 3000:3000 \
  -e REDIS_URL=redis://redis:6379 \
  -e CLEAR_A11Y_TOKEN="$(openssl rand -hex 24)" \
  -e CLEAR_A11Y_WORKERS=2 \
  -e ALLOWED_TARGETS=https://staging.example.com \
  -v clear-a11y-data:/data \
  clear-a11y/server
```

Every server sharing a Redis queue must share `DATA_DIR` (one volume), because results are files. Write image names in full (`docker.io/library/redis:7`, not `redis:7`). Docker always looks short names up on Docker Hub; Podman looks them up in the registries your system lists, and on some systems (Fedora and RHEL with their default settings, for example) it asks which one you meant, or refuses when it can't ask. A full name works everywhere.

### Compose

The [compose sketch in Self-hosting](self-hosting.md#3-more-workers-with-redis) runs with `docker compose up -d` or `podman compose up -d`. `podman compose` hands the file to whichever compose tool is installed. With `docker-compose`, `deploy.replicas` works as in Docker. With `podman-compose`, check that your version supports `deploy.replicas`; if it doesn't, list the worker service several times under different names.

## Where Docker and Podman differ

Everything not listed here is the same in both.

| What                            | Docker                            | Podman                                                                                                                  |
| ------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Health check survives the build | Always                            | Only with `podman build --format docker`                                                                                |
| Per-Dockerfile ignore file      | Read automatically                | Pass `--ignorefile apps/<app>/Dockerfile.dockerignore` (older versions don't find it)                                   |
| Bind mount owned by you         | `--user "$(id -u):$(id -g)"`      | `--userns=keep-id --user "$(id -u):$(id -g)"` when rootless                                                             |
| SELinux hosts (Fedora, RHEL)    | Add `:Z` to the bind mount        | Add `:Z` to the bind mount                                                                                              |
| Short image names (`redis:7`)   | Pulled from Docker Hub            | Depends on the system's registry settings; may ask or refuse. Write `docker.io/library/redis:7`                         |
| Linking containers              | `--link` is legacy; use a network | No `--link`; use a network                                                                                              |
| Health check runs on its own    | Yes                               | Through systemd timers; otherwise run `podman healthcheck run`                                                          |
| Compose                         | `docker compose`                  | `podman compose`; `deploy.replicas` depends on the compose tool                                                         |
| macOS and Windows               | Docker Desktop's VM               | `podman machine` VM (`podman machine init`, then `start`)                                                               |
| Run as a service on Linux       | `--restart unless-stopped`        | `--restart` works while Podman runs; for start at boot use a Quadlet (`.container` unit, see `man podman-systemd.unit`) |

## For contributors: keeping both working

[ADR 0029](adr/0029-container-runtimes.md) is the rule: one Dockerfile per image, using only features both runtimes support, and every container command documented for both.

- If you change a Dockerfile, an ignore file, a container command in these docs, or how the bridge or server starts, check both runtimes and tick the box in the PR template.
- `tools/containers/smoke.sh <docker|podman> <cli|server>` runs the same checks as CI against an image you built with the Nx target. It uses the same flags as this page; change both together.
- `.github/workflows/containers.yml` runs the smoke test for both images under both runtimes on every pull request that touches them, and weekly.
- When the runtimes need different commands, add a row to the table above and cover both paths in the smoke test. If something can only work in one runtime, amend the ADR in the same PR.
