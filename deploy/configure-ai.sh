#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Remove clipboard whitespace and one matching quote pair without changing any
# character inside the credential. Namerefs keep keys out of command arguments.
normalize_api_key() {
  local -n credential=$1
  credential="${credential#"${credential%%[!$' \t\r\n\v\f']*}"}"
  credential="${credential%"${credential##*[!$' \t\r\n\v\f']}"}"
  if [[ ${#credential} -ge 2 && ( "$credential" == \"*\" || "$credential" == \'*\' ) ]];then
    credential=${credential:1:${#credential}-2}
    credential="${credential#"${credential%%[!$' \t\r\n\v\f']*}"}"
    credential="${credential%"${credential##*[!$' \t\r\n\v\f']}"}"
  fi
}
valid_gemini_key() {
  case "${1^^}" in GEMINI_API_KEY=*|GOOGLE_API_KEY=*|OPENAI_API_KEY=*|MUNITO_API_KEY=*|TAVILY_API_KEY=*|APIKEY=*) return 1;;esac
  [[ "$1" =~ ^[A-Za-z0-9._~+/=-]+$ && ${#1} -ge 20 && ${#1} -le 4096 ]]
}
valid_munito_key() { valid_gemini_key "$1"; }
valid_model_id() {
  if [[ "${2:-}" == munito ]];then
    [[ ${#1} -le 160 && "$1" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*(/[A-Za-z0-9][A-Za-z0-9._-]*)?(@eu-provider)?$ && ! "$1" =~ ^([Ss][Kk]-|[Aa][Ii][Zz][Aa]|[Aa][Qq][._-]|[Tt][Vv][Ll][Yy]-|[Mm][Uu][Nn][Ii][Tt][Oo][Aa][Ii]_) ]]
    return
  fi
  [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9._:-]{1,100}$ && ! "$1" =~ ^([Ss][Kk]-|[Aa][Ii][Zz][Aa]|[Aa][Qq][._-]|[Tt][Vv][Ll][Yy]-|[Mm][Uu][Nn][Ii][Tt][Oo][Aa][Ii]_) ]]
}

usage() {
  cat <<'USAGE'
Configure real Product Market Fit research on the Hetzner server.
  sudo bash /opt/businessengine/deploy/configure-ai.sh
  sudo bash /opt/businessengine/deploy/configure-ai.sh --provider gemini
  sudo bash /opt/businessengine/deploy/configure-ai.sh --provider munito
  sudo bash /opt/businessengine/deploy/configure-ai.sh --provider gemini --keep-key --max-tokens 16000000
  sudo bash /opt/businessengine/deploy/configure-ai.sh --keep-key --max-tokens 16000000

The API key is entered privately at a prompt, never as a command argument.
Options: --provider openai|gemini|munito, --model ID, --max-requests N, --max-tokens N,
         --concurrency 1..4, --keep-key.
OpenAI defaults: gpt-6.1-terra, 900 requests, 12000000 tokens, concurrency 3.
Gemini defaults: gemini-3.5-flash-lite, 1000 requests, 12000000 tokens, concurrency 1.
Munito defaults: qwen/qwen3.8-27b, 1000 requests, 12000000 tokens, concurrency 1.
Gemini and Munito use Tavily for public-source research; both keys are entered privately.
Munito inference uses its fixed EU endpoint. Tavily is a separate search service.
Free quotas depend on each service and account; account settings determine charges.
This helper never upgrades account billing. --keep-key preserves unspecified settings.
Limits are per research run, including retries; they are not a guaranteed dollar cap.
Changing providers or models requires restarting an existing research run.
USAGE
}

main() {
  local provider='' model='' requests='' tokens='' concurrency='' keep=0 arg
  while (($#));do
    arg=$1;shift
    case "$arg" in
      --help|-h) usage;return;;
      --keep-key) keep=1;;
      --provider|--model|--max-requests|--max-tokens|--concurrency)
        (($#))||{ printf 'Missing option value.\n' >&2;return 1; }
        case "$arg" in --provider) provider=$1;;--model) model=$1;;--max-requests) requests=$1;;--max-tokens) tokens=$1;;--concurrency) concurrency=$1;;esac;shift;;
      *) printf 'Unknown option.\n' >&2;return 1;;
    esac
  done
  [[ $(uname -s) == Linux && $(id -u) == 0 ]]||{ printf 'Run with sudo on the Hetzner Linux server.\n' >&2;return 1; }
  local app_dir=/opt/businessengine config_dir=/etc/businessengine ai_file=/etc/businessengine/ai.env
  [[ -f "$app_dir/compose.yaml" && -f "$config_dir/.env" ]]||{ printf 'Run deploy/hetzner.sh first.\n' >&2;return 1; }
  [[ -f "$ai_file" && ! -L "$ai_file" ]]||{ printf 'AI configuration must be a regular file.\n' >&2;return 1; }
  exec 9>/run/lock/businessengine-deploy.lock
  flock -n 9||{ printf 'Another deployment/configuration is running.\n' >&2;return 1; }
  read_saved() {
    sed -n "s/^${1}='\([^']*\)'$/\1/p; s/^${1}=\([A-Za-z0-9_.~+/@=:-]*\)$/\1/p" "$ai_file"
  }
  if [[ -z "$provider" && "$keep" == 1 ]];then
    provider=$(read_saved BUSINESS_ENGINE_PMF_PROVIDER)
    if [[ "$provider" == simulation ]];then provider=openai;fi
  fi
  provider=${provider:-openai}
  local prefix label
  case "$provider" in
    openai) prefix=OPENAI;label=OpenAI;;
    gemini) prefix=GEMINI;label=Gemini;;
    munito) prefix=MUNITO;label='Munito (EU)';;
    *) printf 'Provider must be openai, gemini or munito.\n' >&2;return 1;;
  esac
  if ((keep));then
    model=${model:-$(read_saved "${prefix}_PMF_MODEL")}
    requests=${requests:-$(read_saved "${prefix}_PMF_MAX_REQUESTS")}
    tokens=${tokens:-$(read_saved "${prefix}_PMF_MAX_TOKENS")}
    concurrency=${concurrency:-$(read_saved "${prefix}_PMF_CONCURRENCY")}
  fi
  if [[ "$provider" == gemini ]];then
    model=${model:-gemini-3.5-flash-lite};requests=${requests:-1000};concurrency=${concurrency:-1}
  elif [[ "$provider" == munito ]];then
    model=${model:-qwen/qwen3.8-27b};requests=${requests:-1000};concurrency=${concurrency:-1}
  else
    model=${model:-gpt-6.1-terra};requests=${requests:-900};concurrency=${concurrency:-3}
  fi
  tokens=${tokens:-12000000}
  valid_model_id "$model" "$provider"||{ printf 'Invalid model ID.\n' >&2;return 1; }
  [[ "$requests" =~ ^[1-9][0-9]{0,4}$ && "$requests" -le 10000 ]]||{ printf 'Request limit must be 1..10000.\n' >&2;return 1; }
  [[ "$tokens" =~ ^[1-9][0-9]{3,8}$ && "$tokens" -le 100000000 ]]||{ printf 'Token limit must be 1000..100000000.\n' >&2;return 1; }
  [[ "$concurrency" =~ ^[1-4]$ ]]||{ printf 'Concurrency must be 1..4.\n' >&2;return 1; }
  local -a retained_settings=()
  local role model_override
  # Preserve operator-selected social connector endpoints when AI settings change.
  local social_setting social_value
  for social_setting in POSTIZ_BASE_URL POSTIZ_DASHBOARD_URL POSTIZ_MCP_URL;do
    social_value=$(read_saved "$social_setting")
    if [[ -n "$social_value" ]];then
      [[ "$social_value" =~ ^https?://[A-Za-z0-9._:-]+(/[A-Za-z0-9._~/-]*)?$ ]]||{ printf 'Invalid saved Postiz endpoint.\n' >&2;return 1; }
      retained_settings+=("$social_setting='$social_value'")
    fi
  done
  if ((keep));then
    for role in RESEARCH PLANNING EVALUATION;do
      model_override=$(read_saved "${prefix}_${role}_MODEL")
      if [[ -n "$model_override" ]];then
        valid_model_id "$model_override" "$provider"||{ printf 'Invalid saved role model ID.\n' >&2;return 1; }
        retained_settings+=("${prefix}_${role}_MODEL='$model_override'")
      fi
    done
  fi
  if [[ "$provider" == gemini ]];then
    printf 'Gemini writes plans and assessments; Tavily searches public sources. Both have limited free quotas.\n'
    printf 'Account billing settings determine charges. No billing plan or paid fallback is enabled here.\n'
  elif [[ "$provider" == munito ]];then
    printf 'Munito generates plans and assessments through https://api.eu.munito.ai/inference/v1.\n'
    printf 'Tavily searches public sources under its own service terms.\n'
    printf 'Account quotas and billing settings determine charges. No credit purchase, auto top-up or paid fallback is enabled here.\n'
  fi
  docker image inspect businessengine-app:current >/dev/null
  local key='' search_key='' temp_file='' backup="$config_dir/ai.env.previous" mode domain ip
  trap 'unset key search_key; if [[ -n "${temp_file:-}" ]];then rm -f -- "$temp_file";fi' EXIT
  if ((keep));then
    key=$(read_saved "${prefix}_API_KEY")
    if [[ "$provider" == gemini || "$provider" == munito ]];then search_key=$(read_saved TAVILY_API_KEY);fi
  else
    [[ -t 0 ]]||{ printf 'Run in an interactive SSH terminal to enter the key privately.\n' >&2;return 1; }
    IFS= read -r -s -p "$label API key (hidden): " key
    printf '\n'
    if [[ "$provider" == gemini || "$provider" == munito ]];then IFS= read -r -s -p 'Tavily API key (hidden): ' search_key;printf '\n';fi
  fi
  normalize_api_key key
  normalize_api_key search_key
  if [[ "$provider" == openai ]];then
    [[ "$key" =~ ^sk-[A-Za-z0-9_-]+$ && ${#key} -ge 19 && ${#key} -le 1003 ]]||{ printf 'A valid OpenAI key is required; configuration was not changed.\n' >&2;return 1; }
  else
    if [[ "$provider" == gemini ]];then
      valid_gemini_key "$key"||{ printf 'Gemini key format could not be read. Paste only the complete key from AI Studio, without an assignment or embedded spaces. Legacy and authorization keys are supported; configuration was not changed.\n' >&2;return 1; }
    else
      valid_munito_key "$key"||{ printf 'Munito key format could not be read. Paste only the complete key, without an assignment or embedded spaces; configuration was not changed.\n' >&2;return 1; }
    fi
    [[ "$search_key" =~ ^tvly-[A-Za-z0-9_-]+$ && ${#search_key} -ge 21 && ${#search_key} -le 255 ]]||{ printf 'A valid Tavily key is required; configuration was not changed.\n' >&2;return 1; }
  fi
  # Both values are restricted above. The key travels only through stdin and memory.
  printf '{"apiKey":"%s","model":"%s"}' "$key" "$model" | docker run --rm -i --network bridge businessengine-app:current node "server/check-$provider.mjs"
  if [[ "$provider" == gemini || "$provider" == munito ]];then printf '{"apiKey":"%s"}' "$search_key" | docker run --rm -i --network bridge businessengine-app:current node server/check-tavily.mjs;fi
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
  printf "BUSINESS_ENGINE_PMF_PROVIDER=%s\n%s_API_KEY='%s'\n%s_PMF_MODEL='%s'\n%s_PMF_MAX_REQUESTS=%s\n%s_PMF_MAX_TOKENS=%s\n%s_PMF_CONCURRENCY=%s\n" "$provider" "$prefix" "$key" "$prefix" "$model" "$prefix" "$requests" "$prefix" "$tokens" "$prefix" "$concurrency" > "$temp_file"
  if [[ "$provider" == gemini || "$provider" == munito ]];then printf "%s_SEARCH_PROVIDER=tavily\nTAVILY_API_KEY='%s'\n" "$prefix" "$search_key" >> "$temp_file";fi
  if ((${#retained_settings[@]}));then printf '%s\n' "${retained_settings[@]}" >> "$temp_file";fi
  unset key search_key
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

if [[ "${BASH_SOURCE[0]}" == "$0" ]];then main "$@";fi
