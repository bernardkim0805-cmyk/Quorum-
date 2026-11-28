"""Explicit local demo/train/predict commands; artifacts are always advisory."""

import argparse
import json
from pathlib import Path
import sys

from pydantic import ValidationError

from .learner import LearningError
from .predictor import LocalPredictor, read_records, train
from .records import PredictionRequest
from .synthetic import make_synthetic_records


def main() -> int:
    parser = argparse.ArgumentParser(description="Offline Quorum candidate predictions")
    commands = parser.add_subparsers(dest="command", required=True)
    demo = commands.add_parser("demo", help="Write clearly labeled synthetic smoke records")
    demo.add_argument("--data", required=True)
    demo.add_argument("--groups", type=int, default=24)
    training = commands.add_parser("train", help="Fit and evaluate a local candidate artifact")
    training.add_argument("--data", required=True)
    training.add_argument("--artifacts", required=True)
    training.add_argument("--allow-synthetic", action="store_true")
    prediction = commands.add_parser("predict", help="Read one JSON prediction request from stdin")
    prediction.add_argument("--artifacts", required=True)
    arguments = parser.parse_args()
    try:
        if arguments.command == "demo":
            records = make_synthetic_records(arguments.groups)
            destination = Path(arguments.data)
            destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            with destination.open("x", encoding="utf-8") as stream:
                destination.chmod(0o600)
                for record in records:
                    stream.write(record.model_dump_json(by_alias=True) + "\n")
            result = {"synthetic": True, "records": len(records), "taskGroups": arguments.groups}
        elif arguments.command == "train":
            result = train(read_records(arguments.data), arguments.artifacts, allow_synthetic=arguments.allow_synthetic)
        else:
            payload = sys.stdin.buffer.read(65537)
            if len(payload) > 65536:
                raise LearningError("request_too_large")
            request = PredictionRequest.model_validate_json(payload)
            result = LocalPredictor(arguments.artifacts).predict(request)
        print(json.dumps({"ok": True, "result": result}, allow_nan=False), flush=True)
        return 0
    except LearningError as error:
        code = str(error)
    except ValidationError:
        code = "invalid_request_or_record"
    except FileExistsError:
        code = "output_exists"
    except OSError:
        code = "local_file_error"
    except (ValueError, KeyError, TypeError):
        code = "invalid_dataset_or_artifact"
    print(json.dumps({"ok": False, "error": code}), flush=True)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
