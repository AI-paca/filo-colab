"""Ресурсы процесса с учётом ограничений Docker и Colab."""

import math
import os
from pathlib import Path


def resources():
    cpus = len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else os.cpu_count() or 1
    memory = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    root = Path("/sys/fs/cgroup")
    if (root / "cpu.max").is_file():
        quota, period = (root / "cpu.max").read_text().split()
        if quota != "max":
            cpus = min(cpus, math.ceil(int(quota) / int(period)))
    if (root / "memory.max").is_file():
        limit = (root / "memory.max").read_text().strip()
        if limit != "max":
            memory = min(memory, int(limit))
    return cpus, memory // (1024**2)


CPU, RAM_MB = resources()


def workers(mb=350):
    """Не размножаем тяжёлые словари сверх доступной памяти."""
    return min(CPU, max(1, RAM_MB // (2 * mb)))


def configure():
    # Матрицы обрабатываются несколькими процессами. Внутри каждого работает один BLAS.
    for name in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "OMP_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[name] = "1"
    os.environ["USE_TF"] = "0"  # Для BIO нужен только PyTorch.
    os.environ["TOKENIZERS_PARALLELISM"] = "false"
    os.environ["FILO_TAG_WORKERS"] = str(workers(900))


def connect(path):
    import duckdb

    db = duckdb.connect(str(path), config={"threads": CPU, "memory_limit": f"{RAM_MB * 45 // 100}MB"})
    db.execute("SET enable_progress_bar=false")
    return db


def accelerator():
    import torch
    from catboost.utils import get_gpu_device_count

    cuda = torch.cuda.is_available()
    if cuda:
        torch.ones(1, device="cuda").sum().item()
    torch.set_num_threads(CPU if not cuda else 1)
    device = "GPU" if get_gpu_device_count() else "CPU"
    print(f"Потоков CPU · {CPU}   Память · {RAM_MB} МиБ")
    print("PyTorch и Stanza ·", torch.cuda.get_device_name(0) if cuda else "CPU", "· CatBoost ·", device)
    return device


def torch_device():
    import torch

    return "cuda" if torch.cuda.is_available() else "cpu"
