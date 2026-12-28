from __future__ import annotations

import json
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

import deploy.updater_service as service


class NvidiaMetricsTests(unittest.TestCase):
    def test_only_valid_device_rows_and_supported_counters_are_published(self):
        rows = service.parse_nvidia_metrics(
            "NVIDIA GeForce GTX 1050, 0, 53, 2048, 45\n"
            "NVIDIA Second GPU, [Not Supported], 42, 16, [N/A]\n"
            "Driver error: /private/path, 20, 0, 0, 0\n"
            "No devices were found\n"
        )
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0], {
            "name": "NVIDIA GeForce GTX 1050", "utilizationPercent": 0,
            "memoryUsedBytes": 53 * 1024**2, "memoryTotalBytes": 2 * 1024**3,
            "temperatureCelsius": 45,
        })
        self.assertIsNone(rows[1]["utilizationPercent"])
        self.assertIsNone(rows[1]["temperatureCelsius"])
        self.assertIsNone(rows[1]["memoryUsedBytes"])

    def test_fixed_unprivileged_query_and_atomic_file_for_the_application_group(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "nvidia.json"
            stop = threading.Event()
            def sample(*args, **kwargs):
                stop.set()
                return subprocess.CompletedProcess(args, 0, stdout=b"GeForce, 12, 17, 2048, 48\n")

            with mock.patch.object(Path, "exists", return_value=True), \
                    mock.patch.object(service.subprocess, "run", side_effect=sample) as run, \
                    mock.patch.object(service.os, "fchown", create=True) as chown, \
                    mock.patch.object(service.os, "fchmod", create=True) as chmod:
                service.publish_nvidia_metrics(target, 1000, stop)
            self.assertEqual(run.call_args.args[0], [
                "/usr/bin/nvidia-smi",
                "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu",
                "--format=csv,noheader,nounits",
            ])
            self.assertGreater(run.call_args.kwargs["user"], 0)
            self.assertGreater(run.call_args.kwargs["group"], 0)
            self.assertFalse(run.call_args.kwargs.get("shell"))
            self.assertLessEqual(run.call_args.kwargs["timeout"], 5)
            chown.assert_called_once_with(mock.ANY, 0, 1000)
            chmod.assert_called_once_with(mock.ANY, 0o640)
            data = json.loads(target.read_text())
            self.assertEqual(data["gpus"][0]["utilizationPercent"], 12)
            self.assertEqual(list(target.parent.iterdir()), [target])

    def test_failure_does_not_refresh_the_sample_or_break_the_service(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "nvidia.json"
            stop = mock.Mock()
            stop.is_set.side_effect = [False, True]
            with mock.patch.object(Path, "exists", return_value=True), \
                    mock.patch.object(service.subprocess, "run",
                                      side_effect=subprocess.TimeoutExpired("nvidia-smi", 3)) as run:
                service.publish_nvidia_metrics(target, 1000, stop)
            run.assert_called_once()
            self.assertFalse(target.exists())
            stop.wait.assert_called_once()

    def test_waits_for_the_driver_without_starting_a_command(self):
        stop = mock.Mock()
        stop.is_set.side_effect = [False, True]
        with mock.patch.object(Path, "exists", return_value=False), \
                mock.patch.object(service.subprocess, "run") as run:
            service.publish_nvidia_metrics(Path("nvidia.json"), 1000, stop)
        run.assert_not_called()
        stop.wait.assert_called_once_with(30)
