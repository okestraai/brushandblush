"""Blob access for the imaging worker, mirroring the API's StorageService drivers (local filesystem or
Azure Blob/Azurite). Containers are private; this worker never issues URLs."""
from __future__ import annotations

import json
import os
from typing import Optional, Protocol


class Storage(Protocol):
    def get(self, container: str, key: str) -> bytes: ...

    def put(self, container: str, key: str, body: bytes, content_type: str) -> None: ...


def _safe(key: str) -> str:
    parts = key.split("/")
    if not key or key.startswith("/") or "\\" in key or any(p in ("", ".", "..") for p in parts):
        raise ValueError(f"storage: unsafe key {key!r}")
    return key


class LocalStorage:
    def __init__(self, root: str) -> None:
        self.root = root

    def _path(self, container: str, key: str) -> str:
        return os.path.join(self.root, container, *_safe(key).split("/"))

    def get(self, container: str, key: str) -> bytes:
        with open(self._path(container, key), "rb") as f:
            return f.read()

    def put(self, container: str, key: str, body: bytes, content_type: str) -> None:
        p = self._path(container, key)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f:
            f.write(body)
        with open(p + ".meta.json", "w", encoding="utf8") as f:
            json.dump({"contentType": content_type}, f)


class AzureStorage:
    def __init__(self, connection_string: str) -> None:
        from azure.storage.blob import BlobServiceClient

        self.client = BlobServiceClient.from_connection_string(connection_string)

    def get(self, container: str, key: str) -> bytes:
        return self.client.get_blob_client(container, _safe(key)).download_blob().readall()

    def put(self, container: str, key: str, body: bytes, content_type: str) -> None:
        from azure.storage.blob import ContentSettings

        self.client.get_blob_client(container, _safe(key)).upload_blob(body, overwrite=True, content_settings=ContentSettings(content_type=content_type))


_default: Optional[Storage] = None


def default_storage() -> Storage:
    global _default
    if _default is None:
        if os.environ.get("STORAGE_DRIVER", "local") == "azure":
            _default = AzureStorage(os.environ["AZURE_STORAGE_CONNECTION_STRING"])
        else:
            _default = LocalStorage(os.environ.get("STORAGE_LOCAL_DIR", "/data/storage"))
    return _default
