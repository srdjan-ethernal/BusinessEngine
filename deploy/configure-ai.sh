#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

usage() {
  cat <<'USAGE'
Configure real Product Market Fit research on the Hetzner server.
  sudo bash /opt/businessengine/deploy/configure-ai.sh
  sudo bash /opt/businessengine/deploy/configure-ai.sh --keep-key --max-tokens 10000000

The API key is entered privately at a prompt, never as a command argument.
Options: --model ID, --max-requests N, --max-tokens N, --concurrency 1..4, --keep-key.
Defaults: gpt-6.1-terra, 300 requests, 8000000 tokens, concurrency 3.
Limits are per research run, including retries; they are not a guaranteed dollar cap.
Changing models requires restarting an existing research run in the application.
USAGE
}

main() {
  local model=gpt-6.1-terra requests=300 tokens=8000000 concurrency=3 keep=0 arg
  while (($#));do
    arg=$1;shift
    case "$arg" in
      --help|-h) usage;return;;
      --keep-key) keep=1;;
      --model|--max-requests|--max-tokens|--concurrency)
        (($#))||{ printf 'Missing option value.\n' >&2;return 1; }
        case "$arg" in --model) model=$1;;--max-requests) requests=$1;;--max-tokens) tokens=$1;;--concurrency) concurrency=$1;;esac;shift;;
      *) printf 'Unknown option.\n' >&2;return 1;;
    esac
  done
  [[ $(uname -s) == Linux && $(id -u) == 0 ]]||{ printf 'Run with sudo on the Hetzner Linux server.\n' >&2;return 1; }
  [[ "$model" =~ ^[A-Za-z0-9][A-Za-z0-9._:-]{1,100}$ && "$model" != sk-* ]]||{ printf 'Invalid model ID.\n' >&2;return 1; }
  [[ "$requests" =~ ^[1-9][0-9]{0,4}$ && "$requests" -le 10000 ]]||{ printf 'Request limit must be 1..10000.\n' >&2;return 1; }
  [[ "$tokens" =~ ^[1-9][0-9]{3,8}$ && "$tokens" -le 100000000 ]]||{ printf 'Token limit must be 1000..100000000.\n' >&2;return 1; }
  [[ "$concurrency" =~ ^[1-4]$ ]]||{ printf 'Concurrency must be 1..4.\n' >&2;return 1; }
  local app_dir=/opt/businessengine config_dir=/etc/businessengine ai_file=/etc/businessengine/ai.env
  [[ -f "$app_dir/compose.yaml" && -f "$config_dir/.env" ]]||{ printf 'Run deploy/hetzner.sh first.\n' >&2;return 1; }
  [[ -f "$ai_file" && ! -L "$ai_file" ]]||{ printf 'AI configuration must be a regular file.\n' >&2;return 1; }
  exec 9>/run/lock/businessengine-deploy.lock
  flock -n 9||{ printf 'Another deployment/configuration is running.\n' >&2;return 1; }
  docker image inspect businessengine-app:current >/dev/null
  local key='' temp_file='' backup="$config_dir/ai.env.previous" mode domain ip
  trap 'unset key; if [[ -n "${temp_file:-}" ]];then rm -f -- "$temp_file";fi' EXIT
  if ((keep));then
    key=$(sed -n "s/^OPENAI_API_KEY='\([^']*\)'$/\1/p" "$ai_file")
  else
    [[ -t 0 ]]||{ printf 'Run in an interactive SSH terminal to enter the key privately.\n' >&2;return 1; }
    read -r -s -p 'OpenAI API key (hidden): ' key
    printf '\n'
  fi
  [[ "$key" =~ ^sk-[A-Za-z0-9_-]+$ && ${#key} -ge 19 && ${#key} -le 1003 ]]||{ printf 'A valid OpenAI key is required; configuration was not changed.\n' >&2;return 1; }
  # Both values are restricted above. The key travels only through stdin and memory.
  printf '{"apiKey":"%s","model":"%s"}' "$key" "$model" | docker run --rm -i --network bridge businessengine-app:current node server/check-openai.mjs
  mode=$(sed -n "s/^BUSINESS_ENGINE_MODE='\([^']*\)'$/\1/p" "$config_dir/.env")
  if [[ -z "$mode" ]];then
    domain=$(sed -n "s/^BUSINESS_ENGINE_DOMAIN='\([^']*\)'$/\1/p" "$config_dir/.env")
    ip=$(sed -n "s/^BUSINESS_ENGINE_IP='\([^']*\)'$/\1/p" "$config_dir/.env")
    mode=private;if [[ -n "$domain" ]];then mode=https;elif [[ -n "$ip" ]];then mode=ip;fi
  fi
  [[ "$mode" == private || "$mode" == https || "$mode" == ip ]]||{ printf 'Unknown saved deployment mode.\n' >&2;return 1; }
  local -a compose=(docker compose --project-name businessengine --project-directory "$app_dir" --env-file "$config_dir/.env" -f "$app_dir/compose.yaml" -f "$app_dir/deploy/compose.$mode.yaml")
  cp -p "$ai_file" "$backup"
  temp_file=$(mktemp "$config_dir/.ai.env.XXXXXXXX")
  chmod 0600 "$temp_file"
  printf "BUSINESS_ENGINE_PMF_PROVIDER=openai\nOPENAI_API_KEY='%s'\nOPENAI_PMF_MODEL='%s'\nOPENAI_PMF_MAX_REQUESTS=%s\nOPENAI_PMF_MAX_TOKENS=%s\nOPENAI_PMF_CONCURRENCY=%s\n" "$key" "$model" "$requests" "$tokens" "$concurrency" > "$temp_file"
  unset key
  mv "$temp_file" "$ai_file";temp_file=''
  if ! "${compose[@]}" up -d --no-deps --force-recreate --wait --wait-timeout 120 app;then
    cp -p "$backup" "$ai_file"
    "${compose[@]}" up -d --no-deps --force-recreate --wait --wait-timeout 120 app||true
    printf 'Restart failed; previous AI settings were restored.\n' >&2
    return 1
  fi
  printf 'AI configuration saved. Open Product Market Fit and start real research explicitly.\n'
  printf 'Run limits: %s requests, %s tokens; model %s. Research may pause at the limit.\n' "$requests" "$tokens" "$model"
}

main "$@"
