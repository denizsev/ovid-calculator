/* engine.js is a classic browser script, so it is loaded here unchanged into a
   sandbox. The only two globals it needs are stubbed: localStorage, and t(),
   which returns the message key so errors can be asserted independently of
   the interface language. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "engine.js"), "utf8");

function loadEngine(stored = {}) {
    const context = vm.createContext({
        window: {
            localStorage: {
                getItem: key => (key in stored ? stored[key] : null),
                setItem: () => {},
                removeItem: () => {}
            }
        },
        t: key => key
    });
    vm.runInContext(source, context);
    return context;
}

const engine = loadEngine();
const show = (input, app = engine) => app.formatQuantity(app.evaluate(input));
const fails = (input, key) =>
    assert.throws(() => engine.evaluate(input), { message: new RegExp("^" + key.replace(".", "\\.")) });

test("multiplication binds tighter than addition", () => {
    assert.strictEqual(show("2+3*4"), "14");
    assert.strictEqual(show("(2+3)*4"), "20");
});

test("powers are right associative", () => {
    assert.strictEqual(show("2^3^2"), "512");
});

test("unary minus applies after the power", () => {
    assert.strictEqual(show("-2^2"), "-4");
    assert.strictEqual(show("(-2)^2"), "4");
});

test("implicit multiplication and unclosed brackets", () => {
    assert.strictEqual(show("2(3+1)"), "8");
    assert.strictEqual(show("2*(3+4"), "14");
});

test("decimal arithmetic stays exact", () => {
    assert.strictEqual(show("0.1+0.2"), "0.3");
    assert.strictEqual(show("(0.1+0.2)*3-0.9"), "0");
});

test("fraction mode shows the exact value", () => {
    const fractions = loadEngine({ "ovid-fraction": "on" });
    assert.strictEqual(show("1/3+1/6", fractions), "1/2");
    assert.strictEqual(show("sqrt(4/9)", fractions), "2/3");
});

test("mod follows the sign of the divisor", () => {
    assert.strictEqual(show("-7 mod 3"), "2");
    assert.strictEqual(show("7 mod (-3)"), "-2");
});

test("factorial, including the edges", () => {
    assert.strictEqual(show("0!"), "1");
    assert.strictEqual(show("5!"), "120");
    fails("2.5!", "err.factorial");
});

test("trigonometry uses degrees by default", () => {
    assert.strictEqual(show("sin(30)"), "0.5");
    fails("tan(90)", "err.tanUndefined");
});

test("trigonometry uses radians when stored", () => {
    const radians = loadEngine({ "ovid-angle": "RAD" });
    assert.strictEqual(show("cos(π)", radians), "-1");
});

test("domain errors name the failing function", () => {
    fails("sqrt(-1)", "err.negativeRoot");
    fails("ln(0)", "err.lnZero");
    fails("log(-5)", "err.logNegative");
    fails("asin(2)", "err.asinRange");
});

test("malformed input is rejected", () => {
    fails("2+", "err.incomplete");
    fails("2)", "err.brackets");
    fails("1.2.3", "err.invalidNumber");
    fails("2 $ 3", "err.invalidChar");
});

test("inherited object members are not functions or units", () => {
    fails("constructor(1)", "err.unknownToken");
    fails("5 hasOwnProperty", "err.unknownToken");
});

test("units convert and keep a display unit", () => {
    assert.strictEqual(show("5 km + 300 m"), "5.3 km");
    assert.strictEqual(show("3 m * 2 m"), "6 m^2");
    assert.strictEqual(show("10 km / 2 km"), "5");
    assert.strictEqual(show("sqrt(9 m * 1 m)"), "3 m");
});

test("mismatched units are rejected", () => {
    fails("1 m + 1 s", "err.unitMismatch");
    fails("sin(3 m)", "err.dimensionless");
});

test("uncertainty propagates in quadrature", () => {
    const sum = engine.evaluate("10±3 + 20±4");
    assert.strictEqual(sum.v, 30);
    assert.strictEqual(sum.u, 5);
    assert.strictEqual(show("5.2±0.1 * 3"), "15.6 ± 0.3");
});

test("large and tiny numbers are formatted readably", () => {
    assert.strictEqual(engine.formatNumber(1234567.891), "1 234 567.891");
    assert.strictEqual(engine.formatNumber(1e20), "1×10^20");
    assert.strictEqual(engine.formatNumber(-Infinity), "-∞");
    assert.strictEqual(engine.formatNumber(-0), "0");
});

test("warp mode lists each reduction step", () => {
    assert.strictEqual(engine.evaluationSteps("2+3*4").join(" | "), "2 + 3 × 4 | 2 + 12 | 14");
});

test("bound variables can be used in expressions", () => {
    const plot = loadEngine();
    plot.setVariable("x", 3);
    assert.strictEqual(show("x^2+1", plot), "10");
    plot.clearVariables();
    assert.throws(() => plot.evaluate("x"), { message: /^err\.unknownToken/ });
});
