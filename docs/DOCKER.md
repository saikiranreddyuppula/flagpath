# Deploy Flagpath

Run one instance on a Docker host with a local named volume. The private
[image](https://github.com/saikiranreddyuppula/flagpath/pkgs/container/flagpath)
includes the React dashboard, Rust API and migrations. Both Linux AMD64 and
ARM64 use the same tag. Docker Desktop selects the native Linux image.

## First start

With GitHub CLI access to the private repository, run these commands in an
empty directory. The release asset pins the verified multi-platform digest.
Use your own GitHub username and a classic token with
[`read:packages`](https://docs.github.com/packages/working-with-a-github-packages-registry/working-with-the-container-registry)
at the Docker password prompt. GitHub CLI and Docker authenticate separately.

```sh
gh release download v0.1.1 -R saikiranreddyuppula/flagpath -p compose.yaml
docker login ghcr.io -u YOUR_GITHUB_USERNAME
docker compose -p flagpath up -d --wait
docker compose -p flagpath exec flagpath cat /data/bootstrap-password
```

Read the last command's output in a private terminal. Open
[localhost:8080](http://localhost:8080), sign in as `admin@flagpath.local`,
and change the password. Then run
`docker compose -p flagpath exec flagpath rm /data/bootstrap-password`.
Existing users keep their accounts. Restarting never reissues the password.

For plain Docker, use this **instead of** Compose on a fresh host.

```sh
docker run -d --name flagpath --restart unless-stopped \
  --read-only --tmpfs /tmp:rw,noexec,nosuid,nodev,size=32m \
  --cap-drop ALL --security-opt no-new-privileges=true \
  -p 127.0.0.1:8080:8080 -v flagpath_data:/data \
  -e ALLOWED_ORIGINS=http://localhost:8080,http://127.0.0.1:8080 \
  ghcr.io/saikiranreddyuppula/flagpath:0.1.1
docker inspect -f '{{.State.Health.Status}}' flagpath
```

Once healthy, use `docker exec flagpath cat /data/bootstrap-password` for
first login and `docker exec flagpath rm /data/bootstrap-password` afterwards.

## Configuration

- The service listens on port 8080. Compose publishes to loopback. Set
  `FLAGPATH_PORT=8090` in the deployment directory's `.env` to change the host port.
  Keep the internal port at 8080 for the health check. The public health route
  `GET /api/v1/_health` returns `200 ok` when the database answers, otherwise 503.
- For remote access, put an HTTPS reverse proxy on the host and proxy to
  `127.0.0.1:8080`. Allow streaming responses for SDK events. Set
  `ALLOWED_ORIGINS=https://flags.example.com` in `.env`, including any other
  browser SDK origins separated by commas. Keep forwarded-IP trust off unless
  the proxy replaces client-supplied forwarding headers.
- Compose uses `flagpath_data` with `-p flagpath`. Keep that project name.
  The container runs as UID/GID 10001. A bind mount must be writable by this
  user, private, and support hard links. Use local storage for SQLite.
  Preserve the entire volume, including `flagpath.db` and `.flagpath-jwt-secret`.
  Never run `down -v` on a deployment you intend to keep.
- The image runs SQLx migrations before opening the listener. SQLite is the
  default. Use v0.1.1 or later for PostgreSQL or MySQL. The original v0.1.0
  image applied migrations but failed at admin bootstrap on both databases.
  The patch reuses those migrations. Keep the existing schema and volume.
  To use an external database, pass `DATABASE_URL` through
  your deployment's secret manager. Keep the data volume for the signing key
  and first login. Back up the external database separately. See the
  [configuration reference](../README.md#configuration).
- If startup fails, check `docker compose -p flagpath logs --tail=50 flagpath`
  and volume ownership. On a migration checksum error, stop and inspect the
  database version. Never edit migration bookkeeping to force startup.
  If bootstrap was interrupted with an empty users table and a leftover
  password file, preserve that file and configure a fresh output path via
  `BOOTSTRAP_PASSWORD_FILE` in the service environment.

## Back up and upgrade

Before changing versions, record the current image digest and take an offline
backup. Keep the archive private and encrypted at rest. Test recovery separately.

```sh
umask 077
docker compose -p flagpath images
docker image inspect "$(docker compose -p flagpath images -q flagpath)" --format '{{json .RepoDigests}}'
docker compose -p flagpath stop
docker compose -p flagpath run --rm --no-deps -T --entrypoint tar flagpath \
  -C /data -czf - . > "flagpath-$(date -u +%Y%m%dT%H%M%SZ).tgz"
```

Check the backup succeeded before continuing. Set `FLAGPATH_IMAGE` in `.env`
to the new release's full `ghcr.io/...:version` or `ghcr.io/...@sha256:...`.
Review the release notes for Compose changes. Run `docker compose -p flagpath pull`
and `docker compose -p flagpath up -d --wait`. Verify the dashboard and a known flag.

For rollback, stop the new service and restore the previous image digest in
`.env`. Restore the matching backup into a **new** volume so the failed
deployment stays intact. The following uses a separate Compose project and
assumes the original service is stopped and the recovery project is unused.

```sh
docker compose -p flagpath-recovery run --rm --no-deps -T --entrypoint tar flagpath \
  -C /data -xzf - < /path/to/backup.tgz
docker compose -p flagpath-recovery up -d --wait
```

Keep using the recovery project name if you promote it. Restore a matching
external database snapshot before starting the old image if applicable.
Writes made since the snapshot are absent from the restored instance.

## Build and publish

For local validation, run `docker build -t flagpath:local .` and
`scripts/docker-smoke.sh flagpath:local` with Docker, Bash, curl and sqlite3.
The smoke test uses a disposable volume and an ephemeral loopback port.

To test PostgreSQL and MySQL locally, use Node 22 and Docker. These tests use
isolated internal networks and disposable databases, not your environment's
`DATABASE_URL`. They verify migrations, first login, a flag write, toggle,
search and read, then repeat the read after replacing the app container.

```sh
docker pull postgres:16-alpine
docker pull mysql:8.4
node scripts/docker-db-smoke.mjs flagpath:local postgres
node scripts/docker-db-smoke.mjs flagpath:local mysql
```

[GitHub Actions](../.github/workflows/docker.yml) runs Rust, API and native
container tests on pull requests. Bump the backend package version and lockfile,
Compose image, and documentation together. After merging, push a matching
`vMAJOR.MINOR.PATCH` tag on main. Only Actions publishes to private GHCR.
After both fresh-pull jobs pass, Actions attaches `compose.yaml` pinned to
the manifest digest to the GitHub release. Use a new version for fixes.
