"""Submit a UTF-8 script to local Shor Studio and download the completed WAV."""
import argparse
import getpass
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

DEFAULT_PORT=8766


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("script",type=Path)
    parser.add_argument("-o","--output",type=Path)
    parser.add_argument("--port",type=int,default=DEFAULT_PORT,help="Local Shor Studio port (default 8766)")
    args=parser.parse_args()
    output=args.output or args.script.with_suffix(".wav")
    if output.exists():
        parser.error("Output exists. Choose another path with -o.")
    key=os.environ.get("SHOR_API_KEY") or getpass.getpass("Shor Studio API key: ")
    def call(path,data=None):
        headers={"Authorization":"Bearer "+key}
        if data is not None: headers["Content-Type"]="text/plain; charset=utf-8"
        return urlopen(Request(f"http://127.0.0.1:{args.port}"+path,data=data,headers=headers),timeout=60)
    temp=None
    try:
        with call("/api/narrations",args.script.read_bytes()) as response:
            job=json.load(response)
        print("Job",job["id"],"·",job["total"],"sentences",flush=True)
        last=-1
        while job["status"] in ("queued","rendering"):
            if job["done"]!=last:
                last=job["done"]; print(f'{last}/{job["total"]}',flush=True)
            time.sleep(2)
            with call(job["status_url"]) as response: job=json.load(response)
        if job["status"]!="completed": raise ValueError(job.get("error","Generation failed."))
        with call(job["download_url"]) as response, tempfile.NamedTemporaryFile(dir=output.parent,delete=False) as f:
            temp=Path(f.name)
            shutil.copyfileobj(response,f)
        os.link(temp,output)
        print(output)
    except HTTPError as e:
        try: message=json.load(e)["error"]
        except (ValueError,KeyError): message=str(e)
        sys.exit(message)
    except (OSError,URLError,ValueError) as e:
        sys.exit(str(e))
    finally:
        if temp is not None:temp.unlink(missing_ok=True)


if __name__=="__main__":
    main()
