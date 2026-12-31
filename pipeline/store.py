"""Where the files live: the R2 bucket, or a folder for local runs."""
import os
import pathlib
import time
from concurrent.futures import ThreadPoolExecutor

TYPES = {'.json': 'application/json; charset=utf-8', '.parquet': 'application/octet-stream'}


class Folder:
    def __init__(self, root):
        self.root = pathlib.Path(root)

    def get(self, key: str) -> bytes | None:
        p = self.root / key
        return p.read_bytes() if p.exists() else None

    def put(self, key: str, body: bytes):
        p = self.root / key
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(body)

    def age_hours(self, key: str) -> float | None:
        p = self.root / key
        return (time.time() - p.stat().st_mtime) / 3600 if p.exists() else None

    def list(self, prefix: str) -> list[str]:
        return sorted(str(p.relative_to(self.root)) for p in (self.root / prefix).glob('*') if p.is_file())

    def put_all(self, files: dict[str, bytes]):
        for k, v in files.items():
            self.put(k, v)


class R2:
    def __init__(self):
        import boto3
        from botocore.config import Config
        self.bucket = os.environ['R2_BUCKET']
        self.s3 = boto3.client('s3', endpoint_url=f"https://{os.environ['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com", region_name='auto',
                               aws_access_key_id=os.environ['R2_ACCESS_KEY_ID'], aws_secret_access_key=os.environ['R2_SECRET_ACCESS_KEY'],
                               config=Config(retries={'max_attempts': 5}, max_pool_connections=24))

    def get(self, key):
        try:
            return self.s3.get_object(Bucket=self.bucket, Key=key)['Body'].read()
        except self.s3.exceptions.NoSuchKey:
            return None

    def put(self, key, body):
        self.s3.put_object(Bucket=self.bucket, Key=key, Body=body, ContentType=TYPES[pathlib.Path(key).suffix], CacheControl='public, max-age=3600')

    def age_hours(self, key):
        found = self.s3.list_objects_v2(Bucket=self.bucket, Prefix=key, MaxKeys=1).get('Contents')
        return (time.time() - found[0]['LastModified'].timestamp()) / 3600 if found and found[0]['Key'] == key else None

    def list(self, prefix):
        pages = self.s3.get_paginator('list_objects_v2').paginate(Bucket=self.bucket, Prefix=prefix)
        return sorted(o['Key'] for p in pages for o in p.get('Contents', []))

    def put_all(self, files):
        with ThreadPoolExecutor(20) as e:
            list(e.map(lambda kv: self.put(*kv), files.items()))
