/**
 * Loon 3.5.4 六地区节点下载测速
 * 每个节点先进行1次预热（不计入排名），再固定2次正式下载。
 * 按正式测试平均值排名，并将最快节点写入对应地区的 select 手动策略组。
 * 不修改 url-test 时延优选组；串行执行，不切换测速所用的时延优选组节点。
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

  var SELECT_GROUP_MAP = {
    "香港": "香港手动策略",
    "台湾": "台湾手动策略",
    "日本": "日本手动策略",
    "韩国": "韩国手动策略",
    "新加坡": "新国手动策略",
    "美国": "美国手动策略"
  };

  var REGION = ($argument && $argument.region) ? $argument.region : "香港";
  var GROUP = GROUP_MAP[REGION];
  var SELECT_GROUP = SELECT_GROUP_MAP[REGION];
  var TEST_URL = "https://cdn.truefilesize.com/test/test-5mb.bin";
  var EXPECTED_BYTES = 5242880;
  var REQUEST_TIMEOUT = 5000;
  var NODE_TIMEOUT = 15000;
  var TEST_COUNT = 2;
  var results = [];
  var skipped = [];
  var nodes = [];

  function log(s) { console.log(s); }

  function average(values) {
    return values.reduce(function (sum, value) { return sum + value; }, 0) / values.length;
  }

  function volatility(values) {
    var avg = average(values);
    if (avg <= 0 || values.length < 2) return 0;
    return (Math.max.apply(null, values) - Math.min.apply(null, values)) / avg * 100;
  }

  function applyFastestNode() {
    if (!results.length) {
      log("自动选择：没有成功测速的节点，保持原手动策略组选择不变");
      return;
    }

    var fastest = results[0];
    var previous = "";
    try {
      previous = $config.getSelectedPolicy(SELECT_GROUP) || "";
    } catch (e) {
      log("自动选择失败：无法读取手动策略组当前选择");
      return;
    }

    var changed = false;
    try {
      changed = $config.setSelectPolicy(SELECT_GROUP, fastest.name);
    } catch (e) {
      log("自动选择失败：切换手动策略组时发生错误");
      return;
    }

    if (!changed) {
      log("自动选择失败：Loon 未接受切换请求，原选择保持不变");
      log("目标策略组：" + SELECT_GROUP + " | 目标节点：" + fastest.name);
      return;
    }

    var current = "";
    try {
      current = $config.getSelectedPolicy(SELECT_GROUP) || "";
    } catch (e) {
      log("自动选择请求已提交，但无法读取切换后的选择");
      return;
    }

    if (current === fastest.name) {
      log("自动选择成功：" + SELECT_GROUP);
      log("切换前：" + (previous || "未读取到"));
      log("切换后：" + current);
    } else {
      log("自动选择状态待确认：" + SELECT_GROUP);
      log("目标节点：" + fastest.name + " | 当前读取：" + (current || "未读取到"));
    }
  }

  function finish() {
    results.sort(function (a, b) { return b.average - a.average; });
    var stable = results.slice().sort(function (a, b) { return a.volatility - b.volatility; });

    log("");
    log("========== " + REGION + " 节点下载测速结果 ==========");
    log("测速文件：5 MiB | 每节点1次预热（不计入排名）+ 2次正式测试 | 单次请求超时5秒 | 单节点总上限15秒 | 串行测试");
    log("----------------------------------------");
    log("【速度排名】");
    results.forEach(function (r, i) {
      log((i + 1) + ". " + r.name + " | 平均 " + r.average.toFixed(2) +
        " MiB/s | 两次：" + r.speeds[0].toFixed(2) + "、" +
        r.speeds[1].toFixed(2) + " | 波动 " + r.volatility.toFixed(1) + "%");
    });

    log("----------------------------------------");
    log("【重复性排名】（本轮两次成绩越接近，排名越靠前）");
    stable.forEach(function (r, i) {
      log((i + 1) + ". " + r.name + " | 波动 " +
        r.volatility.toFixed(1) + "% | 平均 " +
        r.average.toFixed(2) + " MiB/s");
    });

    log("----------------------------------------");
    if (results.length) {
      log("最快节点：" + results[0].name + " | " + results[0].average.toFixed(2) + " MiB/s");
    } else {
      log("最快节点：无（本轮没有成功节点）");
    }
    if (stable.length) {
      log("本轮重复性最好：" + stable[0].name + " | 波动 " +
        stable[0].volatility.toFixed(1) + "% | 平均 " +
        stable[0].average.toFixed(2) + " MiB/s");
    } else {
      log("本轮重复性最好：无（本轮没有成功节点）");
    }

    log("----------------------------------------");
    log("成功节点：" + results.length + "/" + nodes.length);
    log("跳过节点：" + skipped.length);
    skipped.forEach(function (name) { log("跳过节点：" + name); });

    log("----------------------------------------");
    applyFastestNode();

    log("----------------------------------------");
    log("说明：预热成绩不参与排名；速度为指定测试文件的端到端下载吞吐量估值；两次波动只反映本轮重复性，不代表长期线路稳定性。");
    log("自动选择只修改对应地区的 select 手动策略组，不修改 url-test 时延优选组。");
    log("该结果不等于所有网站或应用的实际速度。");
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
    var nodeFinished = false;
    var nodeTimer = setTimeout(function () {
      if (nodeFinished) return;
      nodeFinished = true;
      skipped.push(name);
      log("单节点测速超过15秒，已放弃并继续下一个节点");
      testNode(index + 1);
    }, NODE_TIMEOUT);

    function finishNode() {
      if (nodeFinished) return false;
      nodeFinished = true;
      clearTimeout(nodeTimer);
      return true;
    }

    function skipNode(message) {
      if (!finishNode()) return;
      skipped.push(name);
      log(message);
      testNode(index + 1);
    }

    log("");
    log("----------------------------------------");
    log("正在测试：" + name);
    log("预热：开始（不计入排名）");

    measure(name, function (warmupError) {
      if (nodeFinished) return;
      if (warmupError) {
        log("预热未完成，继续正式测试");
      } else {
        log("预热完成（不计入排名）");
      }
      runFormalRound(0);
    });

    function runFormalRound(round) {
      if (nodeFinished) return;
      measure(name, function (err, speed) {
        if (nodeFinished) return;
        if (err) {
          skipNode("连接失败，已跳过");
          return;
        }

        speeds.push(speed);
        log("正式测试" + (round + 1) + "：" + speed.toFixed(2) + " MiB/s");

        if (round + 1 < TEST_COUNT) {
          runFormalRound(round + 1);
          return;
        }

        var avg = average(speeds);
        var fluctuation = volatility(speeds);
        if (!finishNode()) return;
        results.push({
          name: name,
          speeds: speeds.slice(),
          average: avg,
          volatility: fluctuation
        });
        log("测试完成：平均 " + avg.toFixed(2) +
          " MiB/s | 波动 " + fluctuation.toFixed(1) + "%");
        testNode(index + 1);
      });
    }
  }

  if (!GROUP || !SELECT_GROUP) {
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
  var policyGroups = config && config.all_policy_groups ? config.all_policy_groups : [];
  function hasGroup(name) {
    return policyGroups.some(function (g) {
      return (typeof g === "string" ? g : g && g.name) === name;
    });
  }

  if (!hasGroup(GROUP)) {
    log("错误：找不到测速策略组：" + GROUP);
    $done();
    return;
  }
  if (!hasGroup(SELECT_GROUP)) {
    log("错误：找不到自动选择目标组：" + SELECT_GROUP);
    $done();
    return;
  }

  log("========== Loon 六地区节点下载测速 ==========");
  log("地区：" + REGION);
  log("测速策略组：" + GROUP);
  log("自动选择目标组：" + SELECT_GROUP);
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
    log("测试方式：每节点1次预热（不计入排名）+ 2次正式测试；单次请求超时5秒；单节点总上限15秒；按正式测试平均值排名");
    testNode(0);
  });
})();
