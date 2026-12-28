"""Local static preview with byte ranges for audio seeking. No dependencies."""
import argparse
import email.utils
import functools
import http.server
import os
import re


class PreviewHandler(http.server.SimpleHTTPRequestHandler):
    def send_head(self):
        self.range_remaining = None
        header = self.headers.get("Range")
        path = self.translate_path(self.path)
        if not header or not os.path.isfile(path):
            return super().send_head()
        try:
            source = open(path, "rb")
        except OSError:
            self.send_error(404, "File not found")
            return None
        stat = os.fstat(source.fileno())
        size = stat.st_size
        if_range = self.headers.get("If-Range")
        if if_range:
            try:
                valid = int(email.utils.parsedate_to_datetime(if_range).timestamp()) == int(stat.st_mtime)
            except (ValueError, TypeError, OverflowError):
                valid = False
            if not valid:
                source.close()
                return super().send_head()
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", header.strip())
        try:
            if not match or not any(match.groups()) or not size:
                raise ValueError
            first, last = match.groups()
            if first:
                start = int(first)
                end = min(int(last), size - 1) if last else size - 1
            else:
                suffix = int(last)
                if suffix <= 0:
                    raise ValueError
                start, end = max(0, size - suffix), size - 1
            if start >= size or start > end:
                raise ValueError
        except ValueError:
            source.close()
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Last-Modified", self.date_time_string(stat.st_mtime))
        self.end_headers()
        source.seek(start)
        self.range_remaining = end - start + 1
        return source

    def end_headers(self):
        self.send_header("Accept-Ranges", "bytes")
        req_path = self.path.split("?", 1)[0].lower()
        if req_path.endswith(("/", ".html", ".js", ".css")):
            self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()

    def copyfile(self, source, outputfile):
        remaining = self.range_remaining
        try:
            if remaining is None:
                return super().copyfile(source, outputfile)
            while remaining:
                chunk = source.read(min(65536, remaining))
                if not chunk:
                    break
                outputfile.write(chunk)
                remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            # Switching tracks can legitimately cancel the previous download.
            pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4173)
    parser.add_argument("--directory", default=os.path.dirname(os.path.abspath(__file__)))
    args = parser.parse_args()
    handler = functools.partial(PreviewHandler, directory=args.directory)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    print(f"Sune preview: http://127.0.0.1:{args.port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
