#!/usr/bin/env bash
# Запуск с чистым /content. В контейнер попадают блокнот и два локальных адреса Git.
set -euo pipefail
code=$(cd "$(dirname "$0")/.." && pwd)
labels=$(cd "$code/../filo-annotations" && pwd)
image=us-docker.pkg.dev/colab-images/public/runtime@sha256:0b01a110f674de7c627882b24f344cefe771696adcf292dcac95111d689fdf30
run=$(mktemp -d "${FILO_RUN_DIR:-/var/tmp}/filo.XXXXXXXX")
printf 'Рабочий каталог %s\n' "$run"
gpu=()
if command -v nvidia-smi >/dev/null && nvidia-smi -L >/dev/null; then
    gpu=(--gpus all)
fi
docker run --rm "${gpu[@]}" --user "$(id -u):$(id -g)" --shm-size=1g \
    -w /content -e HOME=/content -e PYTHONDONTWRITEBYTECODE=1 \
    -e FILO_CODE_URL=git://127.0.0.1:9418/filo-colab \
    -e FILO_LABELS_URL=git://127.0.0.1:9418/filo-annotations \
    -v "$run:/content" -v "$code/user_speech_analysis.ipynb:/content/user_speech_analysis.ipynb:ro" \
    -v "$code/.git:/remotes/filo-colab:ro" -v "$labels/.git:/remotes/filo-annotations:ro" \
    --entrypoint /bin/bash "$image" -ec '
        git daemon --export-all --base-path=/remotes --listen=127.0.0.1 --port=9418 \
            /remotes/filo-colab /remotes/filo-annotations &
        python3 -m jupyter nbconvert --to notebook --execute user_speech_analysis.ipynb \
            --output result.ipynb --ExecutePreprocessor.kernel_name=python3 \
            --ExecutePreprocessor.timeout=-1
        mv result.ipynb filo-colab/
    '
printf 'Готовый блокнот %s/filo-colab/result.ipynb\n' "$run"
