/**
 * Loon 3.5.4 六地区节点下载测速
 * 每个节点：1 次预热 + 2 次正式下载；串行执行，不切换当前策略组节点。
 * 速度单位：MiB/s。稳定性指标：(最高值-最低值)/平均值*100%，仅代表本轮两次测量的波动。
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
  var REQUEST_TIMEOUT = 20000;
  var WARMUP_COUNT = 1;
  var FORMAL_COUNT = 2;
  var results = [];
  var failures = [];
  var nodes = [];

  function log(s) { console.log(s); }

  function finish() {
    results.sort(function (a, b) { return b.average - a.average; });
    var stable = results.slice().sort(function (a, b) { return a.volatility - b.volatility; });

    log("");
    log("========== " + REGION + " 节点下载测速结果 ==========");
    log("测速文件：5 MiB | 1次预热 + 2次正式 | 串行测试");
    log("----------------------------------------");
    log("【速度排名】");
    results.forEach(function (r, i) {
      log((i + 1) + ". " + r.name + " | 平均 " + r.average.toFixed(2) +
        " MiB/s | 两次：" + r.speeds[0].toFixed(2) + "、" +
        r.speeds[1].toFixed(2) + " | 波动 " + r.volatility.toFixed(1) + "%");
    });

    log("----------------------------------------");
    log("【稳定性排名】（波动率越低，本轮两次成绩越接近）");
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
      log("最稳定节点：" + stable[0].name + " | 波动 " +
        stable[0].volatility.toFixed(1) + "% | 平均 " +
        stable[0].average.toFixed(2) + " MiB/s");
    } else {
      log("最稳定节点：无（本轮没有成功节点）");
    }

    log("----------------------------------------");
    log("成功节点：" + results.length + "/" + nodes.length);
    log("失败节点：" + failures.length);
    failures.forEach(function (f) { log("失败：" + f.name + " | " + f.reason); });
    log("说明：该结果是指定测试文件的端到端下载吞吐量估值，不等于所有网站的实际速度。");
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
      if (error) { callback("请求错误：" + error); return; }
      var status = response && (response.statusCode || response.status);
      if (status && Number(status) !== 200) { callback("HTTP " + status); return; }
      var bytes = data && typeof data.length === "number" ? data.length : 0;
      if (!bytes) { callback("响应数据为空"); return; }
      if (bytes !== EXPECTED_BYTES) { callback("文件长度异常：" + bytes + " bytes"); return; }
      var speed = bytes / (Math.max(elapsed, 1) / 1000) / 1048576;
      callback(null, speed, elapsed);
    });
  }

  function testNode(index) {
    if (index >= nodes.length) { finish(); return; }
    var name = nodes[index].name;
    var formalSpeeds = [];
    log("");
    log("----------------------------------------");
    log("正在测试：" + name);

    function warmup(left) {
      if (left <= 0) { formal(0); return; }
      measure(name, function (err, speed) {
        if (err) {
          failures.push({ name: name, reason: "预热失败：" + err });
          log("预热失败：" + err + "，跳过该节点");
          testNode(index + 1);
          return;
        }
        log("预热：" + speed.toFixed(2) + " MiB/s（不计入排名）");
        warmup(left - 1);
      });
    }

    function formal(round) {
      if (round >= FORMAL_COUNT) {
        var avg = (formalSpeeds[0] + formalSpeeds[1]) / 2;
        var volatility = avg > 0 ?
          (Math.max(formalSpeeds[0], formalSpeeds[1]) -
           Math.min(formalSpeeds[0], formalSpeeds[1])) / avg * 100 : 0;
        results.push({ name: name, speeds: formalSpeeds, average: avg, volatility: volatility });
        log("正式测试完成：平均 " + avg.toFixed(2) +
          " MiB/s | 波动 " + volatility.toFixed(1) + "%");
        testNode(index + 1);
        return;
      }
      measure(name, function (err, speed) {
        if (err) {
          failures.push({ name: name, reason: "正式测试" + (round + 1) + "失败：" + err });
          log("正式测试" + (round + 1) + "失败：" + err + "，跳过该节点");
          testNode(index + 1);
          return;
        }
        formalSpeeds.push(speed);
        log("正式测试" + (round + 1) + "：" + speed.toFixed(2) + " MiB/s");
        formal(round + 1);
      });
    }
    warmup(WARMUP_COUNT);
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
    config.all_policy_groups.some(function (g) { return (typeof g === "string" ? g : g && g.name) === GROUP; });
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
    log("测试方式：1次预热 + 2次正式测试；按正式测试平均值排名");
    testNode(0);
  });
})();
