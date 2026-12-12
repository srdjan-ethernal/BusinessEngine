#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

usage() {
  cat <<'USAGE'
BusinessEngine deployment / update (Ubuntu or Debian, run as root)

  sudo bash deploy/hetzner.sh --install-docker
  sudo bash deploy/hetzner.sh --install-docker --domain business.example.com
  sudo bash deploy/hetzner.sh --install-docker --ip 5.222.85.53
  sudo bash /opt/businessengine/deploy/hetzner.sh

Options:
  --install-docker   Install Docker from its official signed apt repository if absent.
  --domain NAME      Enable HTTPS with Caddy; DNS must already point to this server.
  --ip ADDRESS       Enable trusted HTTPS on a public IPv4 address (Caddy 2.10.1+).
  --private          Use localhost:4173 with an SSH tunnel instead of a public domain.
  --help            Show this help.

Repository: https://github.com/srdjan-ethernal/BusinessEngine.git (main)
Code: /opt/businessengine       Config: /etc/businessengine
Data/backups: /var/lib/businessengine
Without --domain or --ip the first install is private. Updates retain the current mode.
USAGE
}

die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

valid_ipv4() {
  local address=$1 octet
  local -a octets=()
  [[ "$address" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || return 1
  IFS=. read -r -a octets <<< "$address"
  ((${#octets[@]} == 4)) || return 1
  for octet in "${octets[@]}"; do
    [[ "$octet" =~ ^(0|[1-9][0-9]{0,2})$ ]] || return 1
    ((10#$octet <= 255)) || return 1
  done
}

require_ip_caddy_version() {
  local version=$1 minimum
  version=${version%% *}; version=${version#v}
  if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    printf 'Cannot verify the Caddy version required for trusted IP certificates.\n' >&2
    return 1
  fi
  minimum=$(printf '%s\n' 2.10.1 "$version" | sort -V | head -n 1)
  if [[ "$minimum" != 2.10.1 ]]; then
    printf 'Trusted IP HTTPS requires Caddy 2.10.1 or newer; image reports %s.\n' "$version" >&2
    return 1
  fi
}

verify_ip_https() {
  local address=$1 attempt code
  for ((attempt=1; attempt<=12; attempt++)); do
    # Verify the public-IP certificate through this host's TLS listener. Do not
    # bypass certificate validation, and do not send the owner's credentials.
    if code=$(curl --noproxy '*' --silent --show-error --connect-timeout 3 --max-time 5 \
      --resolve "$address:443:127.0.0.1" --output /dev/null --write-out '%{http_code}' "https://$address/api/config"); then
      if [[ "$code" == 401 ]]; then return 0; fi
      printf 'Waiting for protected IP HTTPS (%s/12; HTTP %s).\n' "$attempt" "$code" >&2
    else
      printf 'Waiting for a trusted IP certificate (%s/12).\n' "$attempt" >&2
    fi
    if ((attempt<12)); then sleep 5; fi
  done
  printf 'Trusted IP HTTPS did not become ready. Check public TCP 80/443 and Caddy logs; recovering the previous deployment.\n' >&2
  return 1
}

install_docker() {
  [[ -r /etc/os-release ]] || die 'This installer supports Ubuntu and Debian.'
  # This root-owned operating-system file supplies the apt distribution/codename.
  . /etc/os-release
  [[ "$ID" == ubuntu || "$ID" == debian ]] || die 'Install Docker Compose v2.20+ on this distribution first.'
  local codename="${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}" arch
  [[ "$codename" =~ ^[a-z0-9]+$ ]] || die 'Unsupported apt distribution codename.'
  for package in docker.io podman-docker containerd runc; do
    if dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep -q 'install ok installed'; then
      die "Existing $package needs manual review before Docker CE installation; no packages were removed."
    fi
  done
  apt-get update
  apt-get install -y ca-certificates curl git
  install -m 0755 -d /etc/apt/keyrings
  curl --fail --silent --show-error --location "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  arch=$(dpkg --print-architecture)
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' "$arch" "$ID" "$codename" > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
}

# The whole deployment is parsed before git updates this script on disk.
main() {
  local install_requested=0 mode_set=0 mode=private domain='' ip='' arg
  while (($#)); do
    arg=$1; shift
    case "$arg" in
      --install-docker) install_requested=1 ;;
      --domain) (($#)) || die '--domain requires a hostname.'; domain=$1; ip=''; mode=https; shift; mode_set=1 ;;
      --ip) (($#)) || die '--ip requires an IPv4 address.'; ip=$1; domain=''; mode=ip; shift; mode_set=1 ;;
      --private) domain=''; ip=''; mode=private; mode_set=1 ;;
      --help|-h) usage; return ;;
      *) die "Unknown option: $arg" ;;
    esac
  done
  [[ $(uname -s) == Linux ]] || die 'Run this script on the Hetzner Linux server.'
  [[ $(id -u) == 0 ]] || die 'Run with sudo or as root.'
  command -v flock >/dev/null || die 'Install util-linux (flock) first.'
  exec 9>/run/lock/businessengine-deploy.lock
  flock -n 9 || die 'Another BusinessEngine deployment is already running.'

  local app_dir=/opt/businessengine config_dir=/etc/businessengine state_dir=/var/lib/businessengine
  local env_file="$config_dir/.env" data_dir="$state_dir/data" backup_dir=''
  local repository=https://github.com/srdjan-ethernal/BusinessEngine.git
  local old_image='' old_env=0 stopped=0 old_domain='' old_ip='' old_mode=private username='' password_hash='' env_rewritten=0 rollback_compose=0
  local -a compose=()

  setup_compose() {
    compose=(docker compose --project-name businessengine --project-directory "$app_dir" --env-file "$env_file" -f "$app_dir/compose.yaml" -f "$app_dir/deploy/compose.$mode.yaml")
  }

  on_error() {
    local status=$1 line=$2
    trap - ERR
    set +e
    printf '\nDeployment failed at line %s.\n' "$line" >&2
    if ((env_rewritten && old_env)) && ! cp -p "$backup_dir/config.env" "$env_file"; then
      printf 'Configuration recovery failed. Review %s before restarting the app.\n' "$backup_dir" >&2
      exit "$status"
    fi
    if ((stopped)); then
      printf 'Stopping the failed replacement before recovering data.\n' >&2
      local failed_container
      if ! failed_container=$(docker ps -q --filter label=com.docker.compose.project=businessengine --filter label=com.docker.compose.service=app); then
        printf 'Could not inspect the app safely. Database left in place; backup: %s\n' "$backup_dir" >&2
        exit "$status"
      fi
      if [[ -n "$failed_container" ]] && ! docker stop --time 30 "$failed_container"; then
        printf 'Could not stop the app safely. Database left in place; backup: %s\n' "$backup_dir" >&2
        exit "$status"
      fi
      if [[ -f "$backup_dir/data.tar.gz" ]]; then
        if ! mv "$data_dir" "$backup_dir/failed-data"; then
          printf 'Could not preserve replacement data. App left stopped; backup: %s\n' "$backup_dir" >&2
          exit "$status"
        fi
        if ! install -d -m 0750 -o 1000 -g 1000 "$data_dir" || ! tar -xzf "$backup_dir/data.tar.gz" -C "$data_dir"; then
          printf 'Database recovery needs attention. App left stopped; all files kept in %s\n' "$backup_dir" >&2
          exit "$status"
        fi
      fi
      mode=$old_mode; domain=$old_domain; ip=$old_ip
      setup_compose
      if [[ -n "$old_image" ]]; then
        if ((rollback_compose)); then
          compose=(docker compose --project-name businessengine --project-directory "$backup_dir" --env-file "$env_file" -f "$backup_dir/compose.yaml" -f "$backup_dir/deploy/compose.$old_mode.yaml")
        fi
        docker tag "$old_image" businessengine-app:current
        if "${compose[@]}" up -d --remove-orphans --wait --wait-timeout 120; then
          printf 'Previous deployment restored. Backup: %s\n' "$backup_dir" >&2
        else
          printf 'Automatic recovery needs attention. Data was kept in %s.\n' "$backup_dir" >&2
        fi
      else
        printf 'First start failed. App stopped; database restored. Backup: %s\n' "$backup_dir" >&2
      fi
    else
      printf 'No running application or existing database was replaced.\n' >&2
    fi
    exit "$status"
  }
  trap 'on_error $? $LINENO' ERR

  if ! command -v docker >/dev/null; then
    ((install_requested)) || die 'Docker is missing. Rerun with --install-docker or install Docker Compose v2.20+.'
    install_docker
  fi
  command -v git >/dev/null || die 'Install git first (apt-get install git).'
  docker info >/dev/null
  local version minimum
  version=$(docker compose version --short); version=${version#v}
  minimum=$(printf '%s\n' 2.20.0 "$version" | sort -V | head -n 1)
  [[ "$minimum" == 2.20.0 ]] || die 'Docker Compose v2.20 or later is required.'

  install -d -m 0700 "$config_dir" "$state_dir/backups"
  # AI credentials live outside Git and never appear in the printed owner login.
  [[ ! -L "$config_dir/ai.env" ]] || die 'AI configuration must not be a symbolic link.'
  if [[ ! -e "$config_dir/ai.env" ]]; then
    printf 'BUSINESS_ENGINE_PMF_PROVIDER=openai\n' > "$config_dir/ai.env"
  fi
  [[ -f "$config_dir/ai.env" && ! -L "$config_dir/ai.env" ]] || die 'AI configuration must be a regular file.'
  chmod 0600 "$config_dir/ai.env"
  install -d -m 0750 -o 1000 -g 1000 "$data_dir"
  install -d -m 0700 "$state_dir/caddy-data" "$state_dir/caddy-config"
  if [[ -e "$env_file" ]]; then
    [[ -f "$env_file" && ! -L "$env_file" ]] || die 'Configuration must be a regular file.'
    old_env=1
    old_domain=$(sed -n "s/^BUSINESS_ENGINE_DOMAIN='\([^']*\)'$/\1/p" "$env_file")
    old_ip=$(sed -n "s/^BUSINESS_ENGINE_IP='\([^']*\)'$/\1/p" "$env_file")
    old_mode=$(sed -n "s/^BUSINESS_ENGINE_MODE='\([^']*\)'$/\1/p" "$env_file")
    if [[ -z "$old_mode" ]]; then
      old_mode=private
      if [[ -n "$old_domain" ]]; then old_mode=https; elif [[ -n "$old_ip" ]]; then old_mode=ip; fi
    fi
    [[ "$old_mode" == private || "$old_mode" == https || "$old_mode" == ip ]] || die 'Existing deployment mode is invalid; left unchanged.'
    if [[ "$old_mode" == ip ]]; then valid_ipv4 "$old_ip" || die 'Existing IPv4 configuration is invalid; left unchanged.'; fi
    username=$(sed -n "s/^BUSINESS_ENGINE_USERNAME='\([^']*\)'$/\1/p" "$env_file")
    password_hash=$(sed -n "s/^BUSINESS_ENGINE_PASSWORD_HASH='\([^']*\)'$/\1/p" "$env_file")
    if ((!mode_set)); then mode=$old_mode; domain=$old_domain; ip=$old_ip; fi
    [[ "$username" =~ ^[A-Za-z0-9_.-]{1,64}$ ]] || die 'Existing username configuration is invalid; left unchanged.'
    [[ "$password_hash" =~ ^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$ ]] || die 'Existing password hash is invalid; left unchanged.'
  fi
  domain=${domain,,}
  [[ -z "$domain" || ( "$domain" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$ && ${#domain} -le 253 ) ]] || die 'Use a plain DNS hostname, without https://, port, or path.'
  if [[ "$mode" == ip ]]; then
    valid_ipv4 "$ip" || die 'Use a canonical IPv4 address, such as 5.222.85.53, without leading zeros, port or path.'
    command -v curl >/dev/null || die 'Install curl first (apt-get install curl).'
    domain=''
  elif [[ "$mode" == https ]]; then
    [[ -n "$domain" ]] || die 'HTTPS domain mode needs a hostname.'
    ip=''
  else
    domain=''; ip=''
  fi

  backup_dir="$state_dir/backups/$(date -u +%Y%m%dT%H%M%S%N)"
  install -d -m 0700 "$backup_dir"
  if ((old_env)); then cp -p "$env_file" "$backup_dir/config.env"; fi
  if [[ -f "$app_dir/compose.yaml" && -f "$app_dir/deploy/compose.private.yaml" && -f "$app_dir/deploy/compose.https.yaml" && -f "$app_dir/deploy/Caddyfile" ]]; then
    install -d -m 0700 "$backup_dir/deploy"
    cp "$app_dir/compose.yaml" "$backup_dir/compose.yaml"
    cp "$app_dir/deploy/compose.private.yaml" "$app_dir/deploy/compose.https.yaml" "$app_dir/deploy/Caddyfile" "$backup_dir/deploy/"
    if [[ -f "$app_dir/deploy/compose.ip.yaml" ]]; then cp "$app_dir/deploy/compose.ip.yaml" "$backup_dir/deploy/"; fi
    if [[ -f "$app_dir/deploy/Caddyfile.ip" ]]; then cp "$app_dir/deploy/Caddyfile.ip" "$backup_dir/deploy/"; fi
    rollback_compose=1
  fi
  if [[ "$old_mode" == ip && ( ! -f "$backup_dir/deploy/compose.ip.yaml" || ! -f "$backup_dir/deploy/Caddyfile.ip" || "$rollback_compose" != 1 ) ]]; then
    die 'The current IP deployment files are missing; repair them before updating so rollback remains available.'
  fi

  if [[ -d "$app_dir/.git" ]]; then
    [[ $(git -C "$app_dir" rev-parse --show-toplevel) == "$app_dir" ]] || die 'Unexpected Git checkout.'
    [[ $(git -C "$app_dir" remote get-url origin) == "$repository" ]] || die 'Unexpected Git origin; left unchanged.'
    [[ $(git -C "$app_dir" branch --show-current) == main ]] || die 'The deployment checkout must use main.'
    [[ -z $(git -C "$app_dir" status --porcelain) ]] || die 'Checkout has local edits; commit or move them before updating.'
    git -C "$app_dir" fetch origin main
    git -C "$app_dir" merge-base --is-ancestor HEAD origin/main || die 'Local main is ahead of or diverged from GitHub; no reset was performed.'
    git -C "$app_dir" merge --ff-only origin/main
  else
    [[ ! -e "$app_dir" || -z $(ls -A "$app_dir") ]] || die 'The application directory is not an empty Git checkout.'
    git clone --branch main --single-branch "$repository" "$app_dir"
  fi

  setup_compose
  local running_container
  # Look up the existing project without requiring its possibly-new environment.
  running_container=$(docker ps -q --filter label=com.docker.compose.project=businessengine --filter label=com.docker.compose.service=app)
  if [[ -n "$running_container" ]]; then old_image=$(docker inspect --format '{{.Image}}' "$running_container"); fi
  docker build --pull --tag businessengine-app:candidate "$app_dir"

  if ((!old_env)); then
    local password
    username=owner
    password=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
    password_hash=$(printf '%s' "$password" | docker run --rm -i --network none businessengine-app:candidate node server/hetzner.mjs --hash-password)
    [[ "$password_hash" =~ ^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$ ]] || die 'Password initialization failed.'
    printf 'Username: %s\nPassword: %s\n' "$username" "$password" > "$config_dir/credentials.txt"
    chmod 0600 "$config_dir/credentials.txt"
    unset password
  fi
  # Bootstrap secrets stay on the server and are never stored in Git.
  local initial_password_file="$config_dir/initial-password" bootstrap_password=''
  if [[ ! -e "$initial_password_file" ]]; then
    [[ -r /dev/tty ]] || die 'Create /etc/businessengine/initial-password privately before a non-interactive first SaaS update.'
    read -r -s -p 'Initial password for srdjan@ethernat.tech: ' bootstrap_password </dev/tty
    printf '\n' >/dev/tty
    [[ ${#bootstrap_password} -ge 5 && ${#bootstrap_password} -le 256 ]] || die 'Initial password must contain 5–256 characters.'
    (umask 077; printf '%s' "$bootstrap_password" > "$initial_password_file")
    unset bootstrap_password
  fi
  [[ -f "$initial_password_file" && ! -L "$initial_password_file" ]] || die 'Initial password must be a regular private file.'
  chown 1000:1000 "$initial_password_file"
  chmod 0400 "$initial_password_file"
  local origin=''
  if [[ "$mode" == https ]]; then origin="https://$domain"; elif [[ "$mode" == ip ]]; then origin="https://$ip"; fi
  # Single quotes preserve literal dollar signs in the scrypt hash. Never source this file.
  env_rewritten=1
  local proxy_token=''
  if [[ -f "$env_file" ]]; then proxy_token=$(sed -n "s/^BUSINESS_ENGINE_PROXY_TOKEN='\([a-f0-9]\{64\}\)'$/\1/p" "$env_file"); fi
  if [[ ! "$proxy_token" =~ ^[a-f0-9]{64}$ ]]; then proxy_token=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n'); fi
  printf "BUSINESS_ENGINE_USERNAME='%s'\nBUSINESS_ENGINE_PASSWORD_HASH='%s'\nPUBLIC_ORIGIN='%s'\nBUSINESS_ENGINE_DOMAIN='%s'\nBUSINESS_ENGINE_IP='%s'\nBUSINESS_ENGINE_MODE='%s'\nBUSINESS_ENGINE_PROXY_TOKEN='%s'\n" "$username" "$password_hash" "$origin" "$domain" "$ip" "$mode" "$proxy_token" > "$env_file"
  chmod 0600 "$env_file"
  "${compose[@]}" config --quiet
  if [[ "$mode" != private ]]; then
    "${compose[@]}" pull caddy
    if [[ "$mode" == ip ]]; then
      local caddy_version
      caddy_version=$("${compose[@]}" run --rm --no-deps --entrypoint caddy caddy version)
      require_ip_caddy_version "$caddy_version"
    fi
    "${compose[@]}" run --rm --no-deps --entrypoint caddy caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
  fi
  # Build and download first; the existing app stops only for a consistent backup.
  stopped=1
  "${compose[@]}" stop app
  tar -czf "$backup_dir/data.tar.gz.partial" -C "$data_dir" .
  mv "$backup_dir/data.tar.gz.partial" "$backup_dir/data.tar.gz"
  docker tag businessengine-app:candidate businessengine-app:current
  "${compose[@]}" up -d --remove-orphans --wait --wait-timeout 120
  if [[ "$mode" == ip ]]; then verify_ip_https "$ip"; fi
  stopped=0
  trap - ERR
  printf '\nBusinessEngine updated to %s\n' "$(git -C "$app_dir" rev-parse --short HEAD)"
  printf 'Company sign-in: srdjan@ethernat.tech (use the private initial password; existing password changes are preserved).\nBackup: %s\n' "$backup_dir"
  if [[ "$mode" == ip ]]; then
    printf 'Open https://%s (trusted IP certificate verified; Caddy 2.10.1+; public TCP 80/443 required).\n' "$ip"
  elif [[ "$mode" == https ]]; then
    printf 'Open https://%s (DNS and inbound ports 80/443 must reach this server).\n' "$domain"
  else
    printf 'Private mode. On your computer: ssh -L 4173:127.0.0.1:4173 YOUR_USER@YOUR_SERVER_IP\nThen open http://localhost:4173 and sign in with your company account.\n'
  fi
}

main "$@"
