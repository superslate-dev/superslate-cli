# superslate

Create your own TypeScript SaaS application from a licensed Superslate release.

```sh
bunx superslate@latest my-saas
```

You can also launch the CLI via npm (`npx superslate@latest my-saas`). Either launcher scaffolds the
same Bun workspace (`bun.lock`) and requires Bun for dependency installation unless `--no-install`
is passed.

The CLI prompts for your licence key, editions, application name, brand, optional cloud deployment
configuration, dependency installation, Git initialization, and optional immediate startup. It
derives the workspace namespace from the brand, generates a unique `BETTER_AUTH_SECRET`, picks an
available local Postgres port, and refuses to overwrite a non-empty directory.

## Source access

This npm package does not contain the licensed source. Pass your purchase licence key interactively,
via `--license-key`, or via `SUPERSLATE_LICENSE_KEY`.

The CLI exchanges the key for the newest release your licence covers (or `--source-version <tag>`),
downloads it, and verifies its checksum and manifest before extracting. The key travels in a request
body or `Authorization` header, never in a URL or log. A refunded licence stops downloading
immediately.

All-access purchases also include optional read access to the private source repository after
connecting GitHub in the customer portal; it is not required to download or scaffold.

## Verifying the command

The command invokes `git`, `tar`, and `bun` on your machine, has zero runtime dependencies, is
open-sourced at [superslate-dev/superslate-cli](https://github.com/superslate-dev/superslate-cli),
and publishes from CI with npm provenance:

```sh
npm view superslate dist.attestations
```

## Licensing

The command is MIT licensed. Product Code downloaded through a licence key is governed by the
Commercial Software License supplied with your order.

## Commands and options

Subcommand: `superslate deploy configure` configures cloud deployment for an existing scaffold.

Key options (`superslate --help` prints the full list):

```text
--license-key <key>         Licence key (or SUPERSLATE_LICENSE_KEY)
--source-version <version>  Pin an immutable release tag
--scope <namespace>         Override derived workspace scope
--brand <name>              Override display brand name
--web / --no-web            Include or omit the React SPA + Bun/Hono API edition
--start-edition / --no-start-edition
                            Include or omit the TanStack Start + Cloudflare D1 edition
--mobile / --no-mobile      Include or omit the Expo mobile edition
--bundle-id <id>            Override iOS/Android mobile bundle identifier
--app-domain <domain>       Configure mobile universal-link domain
--cloud <target>            Lock cloud target (railway, aws, gcp)
--storage <provider>        Lock storage provider (r2, s3, gcs)
--frontend <target>         Lock frontend target (native, cloudflare)
--no-deploy                 Skip interactive cloud deployment setup
--install / --no-install    Install or skip Bun dependencies
--git / --no-git            Initialize or skip Git
--start / --no-start        Start Postgres and dev servers after creation
--yes                       Accept defaults without prompts
-v, --version               Print CLI version
-h, --help                  Print full option help
```

For reproducible automation, pin an exact CLI version:

```sh
bunx superslate@0.13.0 my-saas --yes --no-start
```

Product information: [superslate.dev](https://superslate.dev)
