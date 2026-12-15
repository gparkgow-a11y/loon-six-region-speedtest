/**
 * Loon 3.5.4 六地区节点下载测速
 * 自适应测试：先测2次；两次相对差异超过15%时追加第3次。
 * 2次结果采用平均值；3次结果采用中位数作为排名速度。
 * 串行执行，不切换当前策略组节点。
 */
(function () {
  var GROUP_MAP = {
    "香港": "香港时延优选",
    "台湾": "台湾时延优选",
    "日本": "日本时延优选",
    "韩国": "韩国时延优选",
    "新加坡": "新国时延优选",
    "美国": "美国时延优选"
  };

  var REGION = ($argument && $argument.region) ? $argument.region : "香港";
  var GROUP = GROUP_MAP[REGION];
  var TEST_URL = "https://cdn.truefilesize.com/test/test-5mb.bin";
  var EXPECTED_BYTES = 5242880;
  var REQUEST_TIMEOUT = 8000;
  var EXTRA_TEST_THRESHOLD = 15;
  var results = [];
  var failures = [];
  var nodes = [];

  function log(s) { console.log(s); }

  function average(values) {
    return values.reduce(function (sum, value) { return sum + value; }, 0) / values.length;
  }

  function median(values) {
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    return sorted[Math.floor(sorted.length / 2)];
  }

  function getVolatility(values) {
    var avg = average(values);
    if (avg <= 0) return 0;
    return (Math.max.apply(null, values) - Math.min.apply(null, values)) / avg * 100;
  }

  function finish() {
    results.sort(function (a, b) { return b.rankSpeed - a.rankSpeed; });
    var stable = results.slice().sort(function (a, b) { return a.volatility - b.volatility; });

    log("");
    log("========== " + REGION + " 节点下载测速结果 ==========");
    log("测速文件：5 MiB | 每节点2次起步，波动超过15%追加第3次 | 串行测试");
    log("----------------------------------------");
    log("【速度排名】");
    results.forEach(function (r, i) {
      log((i + 1) + ". " + r.name + " | 采用速度 " + r.rankSpeed.toFixed(2) +
        " MiB/s | " + r.speeds.length + "次：" +
        r.speeds.map(function (v) { return v.toFixed(2); }).join("、") +
        " | 均值 " + r.average.toFixed(2) + " | 波动 " +
        r.volatility.toFixed(1) + "%");
    });

    log("----------------------------------------");
    log("【稳定性排名】（本轮测量波动率越低越稳定）");
    stable.forEach(function (r, i) {
      log((i + 1) + ". " + r.name + " | 波动 " +
        r.volatility.toFixed(1) + "% | 采用速度 " +
        r.rankSpeed.toFixed(2) + " MiB/s | " + r.speeds.length + "次");
    });

    log("----------------------------------------");
    if (results.length) {
      log("最快节点：" + results[0].name + " | " + results[0].rankSpeed.toFixed(2) + " MiB/s");
    } else {
      log("最快节点：无（本轮没有成功节点）");
    }
    if (stable.length) {
      log("最稳定节点：" + stable[0].name + " | 波动 " +
        stable[0].volatility.toFixed(1) + "% | 采用速度 " +
        stable[0].rankSpeed.toFixed(2) + " MiB/s");
    } else {
      log("最稳定节点：无（本轮没有成功节点）");
    }

    log("----------------------------------------");
    log("成功节点：" + results.length + "/" + nodes.length);
    log("跳过节点：" + failures.length);
    failures.forEach(function (name) { log("跳过节点：" + name); });
    log("说明：采用速度用于本轮节点排序；波动率只反映本轮2至3次测量差异，不代表长期稳定性。");
    log("测速结果是指定测试文件的端到端下载吞吐量估值，不等于所有网站或应用的实际速度。");
    $done();
  }

  function measure(nodeName, callback) {
    var url = TEST_URL + "?_=" + Date.now() + "_" + Math.floor(Math.random() * 100000);
    var start = Date.now();
    $httpClient.get({
      url: url,
      node: nodeName,
      timeout: REQUEST_TIMEOUT,
      "binary-mode": true,
      headers: {
        "Cache-Control": "no-cache, no-store",
        "Pragma": "no-cache"
      }
    }, function (error, response, data) {
      var elapsed = Date.now() - start;
      if (error) { callback(error); return; }
      var status = response && (response.statusCode || response.status);
      if (status && Number(status) !== 200) { callback("HTTP " + status); return; }
      var bytes = data && typeof data.length === "number" ? data.length : 0;
      if (bytes !== EXPECTED_BYTES) { callback("响应长度异常"); return; }
      var speed = bytes / (Math.max(elapsed, 1) / 1000) / 1048576;
      callback(null, speed);
    });
  }

  function testNode(index) {
    if (index >= nodes.length) { finish(); return; }
    var name = nodes[index].name;
    var speeds = [];
    log("");
    log("----------------------------------------");
    log("正在测试：" + name);

    function complete(extraFailed) {
      var avg = average(speeds);
      var rankSpeed = speeds.length === 3 ? median(speeds) : avg;
      var volatility = getVolatility(speeds);
      results.push({
        name: name,
        speeds: speeds.slice(),
        average: avg,
        rankSpeed: rankSpeed,
        volatility: volatility
      });
      log("测试完成：采用速度 " + rankSpeed.toFixed(2) +
        " MiB/s | 均值 " + avg.toFixed(2) +
        " MiB/s | 波动 " + volatility.toFixed(1) + "%" +
        (extraFailed ? " | 第3次未完成，采用前两次结果" : ""));
      testNode(index + 1);
    }

    function runRound(round) {
      measure(name, function (err, speed) {
        if (err) {
          if (round < 2) {
            failures.push(name);
            log("连接失败，已跳过");
            testNode(index + 1);
          } else {
            log("追加测试连接失败，保留前两次结果");
            complete(true);
          }
          return;
        }

        speeds.push(speed);
        log("测试" + (round + 1) + "：" + speed.toFixed(2) + " MiB/s");

        if (round === 0) {
          runRound(1);
          return;
        }

        if (round === 1) {
          var pairAvg = average(speeds);
          var difference = pairAvg > 0 ?
            Math.abs(speeds[0] - speeds[1]) / pairAvg * 100 : 0;
          if (difference > EXTRA_TEST_THRESHOLD) {
            log("两次差异 " + difference.toFixed(1) +
              "%，超过 " + EXTRA_TEST_THRESHOLD + "%，追加第3次测试");
            runRound(2);
          } else {
            complete(false);
          }
          return;
        }

        complete(false);
      });
    }

    runRound(0);
  }

  if (!GROUP) {
    log("错误：未识别地区参数：" + REGION);
    $done();
    return;
  }

  var configRaw = $config.getConfig();
  var config;
  try {
    config = typeof configRaw === "string" ? JSON.parse(configRaw || "{}") : (configRaw || {});
  } catch (e) {
    log("读取配置摘要失败：" + e);
    $done();
    return;
  }
  var groupExists = config && config.all_policy_groups &&
    config.all_policy_groups.some(function (g) {
      return (typeof g === "string" ? g : g && g.name) === GROUP;
    });
  if (!groupExists) {
    log("错误：找不到策略组：" + GROUP);
    $done();
    return;
  }

  log("========== Loon 六地区节点下载测速 ==========");
  log("地区：" + REGION);
  log("策略组：" + GROUP);
  log("测速文件：" + TEST_URL);
  log("读取策略组节点中……");

  $config.getSubPolicies(GROUP, function (raw) {
    try {
      var list = typeof raw === "string" ? JSON.parse(raw) : raw;
      nodes = (list || []).filter(function (item) {
        return item && item.type === "node" && item.name;
      });
    } catch (e) {
      log("读取节点失败：" + e);
      $done();
      return;
    }

    if (!nodes.length) {
      log("错误：该策略组没有读取到可测速节点。");
      $done();
      return;
    }

    log("成功读取节点：" + nodes.length);
    log("测试方式：2次起步；两次差异超过15%追加第3次；按采用速度排名");
    testNode(0);
  });
})();
