#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

usage() {
  cat <<'USAGE'
BusinessEngine deployment / update (Ubuntu or Debian, run as root)

  sudo bash deploy/hetzner.sh --install-docker
  sudo bash deploy/hetzner.sh --install-docker --domain business.example.com
  sudo bash /opt/businessengine/deploy/hetzner.sh

Options:
  --install-docker   Install Docker from its official signed apt repository if absent.
  --domain NAME      Enable HTTPS with Caddy; DNS must already point to this server.
  --private          Use localhost:4173 with an SSH tunnel instead of a public domain.
  --help            Show this help.

Repository: https://github.com/srdjan-ethernal/BusinessEngine.git (main)
Code: /opt/businessengine       Config: /etc/businessengine
Data/backups: /var/lib/businessengine
Without a domain the first install is private. Updates retain the current mode.
USAGE
}

die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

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
  local install_requested=0 mode_set=0 domain='' arg
  while (($#)); do
    arg=$1; shift
    case "$arg" in
      --install-docker) install_requested=1 ;;
      --domain) (($#)) || die '--domain requires a hostname.'; domain=$1; shift; mode_set=1 ;;
      --private) domain=''; mode_set=1 ;;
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
  local old_image='' old_env=0 stopped=0 old_domain='' username='' password_hash='' env_rewritten=0 rollback_compose=0
  local -a compose=()

  setup_compose() {
    local selected_mode=private
    [[ -z "$domain" ]] || selected_mode=https
    compose=(docker compose --project-name businessengine --project-directory "$app_dir" --env-file "$env_file" -f "$app_dir/compose.yaml" -f "$app_dir/deploy/compose.$selected_mode.yaml")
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
      domain=$old_domain
      setup_compose
      if [[ -n "$old_image" ]]; then
        if ((rollback_compose)); then
          local old_mode=private
          [[ -z "$domain" ]] || old_mode=https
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
  install -d -m 0750 -o 1000 -g 1000 "$data_dir"
  install -d -m 0700 "$state_dir/caddy-data" "$state_dir/caddy-config"
  if [[ -e "$env_file" ]]; then
    [[ -f "$env_file" && ! -L "$env_file" ]] || die 'Configuration must be a regular file.'
    old_env=1
    old_domain=$(sed -n "s/^BUSINESS_ENGINE_DOMAIN='\([^']*\)'$/\1/p" "$env_file")
    username=$(sed -n "s/^BUSINESS_ENGINE_USERNAME='\([^']*\)'$/\1/p" "$env_file")
    password_hash=$(sed -n "s/^BUSINESS_ENGINE_PASSWORD_HASH='\([^']*\)'$/\1/p" "$env_file")
    ((mode_set)) || domain=$old_domain
    [[ "$username" =~ ^[A-Za-z0-9_.-]{1,64}$ ]] || die 'Existing username configuration is invalid; left unchanged.'
    [[ "$password_hash" =~ ^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$ ]] || die 'Existing password hash is invalid; left unchanged.'
  fi
  domain=${domain,,}
  [[ -z "$domain" || ( "$domain" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$ && ${#domain} -le 253 ) ]] || die 'Use a plain DNS hostname, without https://, port, or path.'

  backup_dir="$state_dir/backups/$(date -u +%Y%m%dT%H%M%S%N)"
  install -d -m 0700 "$backup_dir"
  if ((old_env)); then cp -p "$env_file" "$backup_dir/config.env"; fi
  if [[ -f "$app_dir/compose.yaml" && -f "$app_dir/deploy/compose.private.yaml" && -f "$app_dir/deploy/compose.https.yaml" && -f "$app_dir/deploy/Caddyfile" ]]; then
    install -d -m 0700 "$backup_dir/deploy"
    cp "$app_dir/compose.yaml" "$backup_dir/compose.yaml"
    cp "$app_dir/deploy/compose.private.yaml" "$app_dir/deploy/compose.https.yaml" "$app_dir/deploy/Caddyfile" "$backup_dir/deploy/"
    rollback_compose=1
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
  local origin=''
  [[ -z "$domain" ]] || origin="https://$domain"
  # Single quotes preserve literal dollar signs in the scrypt hash. Never source this file.
  env_rewritten=1
  printf "BUSINESS_ENGINE_USERNAME='%s'\nBUSINESS_ENGINE_PASSWORD_HASH='%s'\nPUBLIC_ORIGIN='%s'\nBUSINESS_ENGINE_DOMAIN='%s'\n" "$username" "$password_hash" "$origin" "$domain" > "$env_file"
  chmod 0600 "$env_file"
  "${compose[@]}" config --quiet
  if [[ -n "$domain" ]]; then "${compose[@]}" pull caddy; fi
  # Build and download first; the existing app stops only for a consistent backup.
  stopped=1
  "${compose[@]}" stop app
  tar -czf "$backup_dir/data.tar.gz.partial" -C "$data_dir" .
  mv "$backup_dir/data.tar.gz.partial" "$backup_dir/data.tar.gz"
  docker tag businessengine-app:candidate businessengine-app:current
  "${compose[@]}" up -d --remove-orphans --wait --wait-timeout 120
  stopped=0
  trap - ERR
  printf '\nBusinessEngine updated to %s\n' "$(git -C "$app_dir" rev-parse --short HEAD)"
  printf 'Credentials: sudo cat %s/credentials.txt\nBackup: %s\n' "$config_dir" "$backup_dir"
  if [[ -n "$domain" ]]; then
    printf 'Open https://%s (DNS and inbound ports 80/443 must reach this server).\n' "$domain"
  else
    printf 'Private mode. On your computer: ssh -L 4173:127.0.0.1:4173 YOUR_USER@YOUR_SERVER_IP\nThen open http://localhost:4173 and use the generated credentials.\n'
  fi
}

main "$@"
