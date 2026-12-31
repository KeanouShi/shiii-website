#!/bin/bash
# macOS 的 Finder 不保证加载用户的 shell 配置。
set -u
umask 077
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin:${PATH:-}"
export HUIBEN_PORT=5198 PYTHONDONTWRITEBYTECODE=1
unset HUIBEN_ORIGIN
url="http://127.0.0.1:$HUIBEN_PORT"
data_dir="${HUIBEN_DATA_DIR:-$HOME/Library/Application Support/shiii-huiben}"

show_error() {
  printf '\n%s\n' "$1" >&2
  if [[ -t 0 ]]; then read -r -p '按回车键退出。' ignored; fi
  exit 1
}

cd -P -- "$(dirname -- "$0")" || show_error '找不到程序目录。'
[[ -r server.py && -r static/index.html ]] || show_error '请把启动文件放回完整的 huiben 文件夹里。'

check_service() {
  /usr/bin/curl -q -fs --max-time 2 --noproxy '*' "$url/" | /usr/bin/cmp -s static/index.html - &&
    [[ "$(/usr/bin/curl -q -fs --max-time 2 --noproxy '*' "$url/api/me")" == '{"user":null}' ]]
}

open_page() {
  /usr/bin/open "$url/" || printf '请在浏览器中打开 %s/\n' "$url"
}

if check_service; then
  echo '回本了么已在运行，正在打开页面。'
  open_page
  exit 0
fi
if /usr/sbin/lsof -nP -iTCP:"$HUIBEN_PORT" -sTCP:LISTEN -t >/dev/null 2>&1; then
  show_error '本机 5198 端口正在使用。若刚启动过，请稍等片刻再试。'
fi

echo '正在启动回本了么…'
runtime=''
candidate=''
for py in "$PWD/.venv/bin/python3" "$data_dir/.venv/bin/python3" \
  /Library/Frameworks/Python.framework/Versions/Current/bin/python3 \
  /Library/Frameworks/Python.framework/Versions/3.*/bin/python3 \
  /opt/homebrew/bin/python3 /usr/local/bin/python3 "$(command -v python3 || true)"; do
  [[ -x "$py" ]] || continue
  "$py" -c 'import hashlib,sys; assert sys.version_info >= (3,10) and hasattr(hashlib,"scrypt")' 2>/dev/null || continue
  [[ -n "$candidate" ]] || candidate="$py"
  if "$py" -c 'import fastapi, uvicorn, pydantic; assert hasattr(pydantic.BaseModel, "model_validate_json")' 2>/dev/null; then
    runtime="$py"
    break
  fi
done

if [[ -z "$runtime" ]]; then
  [[ -n "$candidate" ]] || show_error '请先安装 Python 3.10 或更新版本，然后重新双击。详情见 README.md。'
  echo '尚未安装完整依赖。可以从 PyPI 下载，并安装在本机独立的 Python 环境中。'
  read -r -p '是否安装？输入 y 并按回车继续，直接回车退出。' answer
  [[ "${answer:-}" == [yY] ]] || exit 0
  runtime="$data_dir/.venv/bin/python3"
  if [[ ! -x "$runtime" ]]; then
    "$candidate" -m venv "$data_dir/.venv" || show_error '创建独立 Python 环境失败，请检查目录权限。'
  fi
  "$runtime" -m pip install -r requirements.txt || show_error '依赖安装失败，请确认网络可用后重试。'
fi

printf '网址：%s/\n数据目录：%s\n' "$url" "$data_dir"
echo '使用时请保留本窗口。停止服务请在此窗口按 Control + C。'
(
  for ((n=0; n<80; n++)); do
    if check_service; then open_page; exit 0; fi
    /bin/sleep 0.25
  done
  printf '页面未能自动打开，请访问 %s/ 或检查上面的提示。\n' "$url"
) &
opener=$!
"$runtime" server.py
status=$?
if [[ "$(jobs -pr)" == "$opener" ]]; then
  kill "$opener" 2>/dev/null || true
fi
wait "$opener" 2>/dev/null || true
if [[ $status -ne 0 && $status -ne 130 ]]; then
  show_error '服务启动失败。请保留上面的提示，以便排查。'
fi
