import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { answerWithGnxSmith, calculateGnxSmithArithmetic, convertGnxSmithUnits, isGnxSmithGreeting } from "../server/gnxSmith";

describe("GNX SMITH arithmetic", () => {
  it("answers the reported natural-language arithmetic question", () => {
    expect(calculateGnxSmithArithmetic("What will be 4-20+284-10?")).toBe("258");
    expect(answerWithGnxSmith("What will be 4-20+284-10?")).toMatchObject({
      reply: "258",
      confidence: "grounded",
      toolsUsed: ["calculator"],
      sources: [],
    });
  });

  it("supports precedence, parentheses, decimals, and unary signs", () => {
    expect(calculateGnxSmithArithmetic("2 + 3 * 4")).toBe("14");
    expect(calculateGnxSmithArithmetic("what is (12 + 8) * 3?")).toBe("60");
    expect(calculateGnxSmithArithmetic("-4 + 2.5")).toBe("-1.5");
    expect(calculateGnxSmithArithmetic("20 % 6")).toBe("2");
    expect(calculateGnxSmithArithmetic("What is 15% of 240?")).toBe("36");
    expect(calculateGnxSmithArithmetic("30 is what percent of 120?")).toBe("25%");
  });

  it("rejects non-arithmetic text, malformed expressions, and division by zero", () => {
    expect(calculateGnxSmithArithmetic("Tell me about GNX SMITH")).toBeNull();
    expect(calculateGnxSmithArithmetic("2 + (3 *")).toBeNull();
    expect(calculateGnxSmithArithmetic("8 / 0")).toBeNull();
    expect(calculateGnxSmithArithmetic("2 ** 8")).toBeNull();
  });

  it("does not expose system prompt instructions as knowledge excerpts", () => {
    const result = answerWithGnxSmith("What is GNX SMITH?");
    expect(result.reply).not.toContain("Default response shape");
    expect(result.sources).not.toContain("system_prompt.md");
  });
});


describe("GNX SMITH knowledge retrieval", () => {
  it("uses authored conversation examples for direct questions and paraphrases", () => {
    expect(answerWithGnxSmith("What is an API?")).toMatchObject({
      reply: expect.stringContaining("two pieces of software"),
      confidence: "grounded",
      toolsUsed: ["knowledge_retrieval"],
    });
    expect(answerWithGnxSmith("Can you explain recursion?")).toMatchObject({
      reply: expect.stringContaining("function calls itself"),
      confidence: "grounded",
    });
  });

  it("does not force a weak nearest-example match", () => {
    expect(answerWithGnxSmith("Tell me about the moon").confidence).toBe("limited");
  });
});


describe("GNX SMITH unit conversion tool", () => {
  it("converts common length, mass, volume, and temperature units", () => {
    expect(convertGnxSmithUnits("convert 5 km to miles")).toBe("5 km = 3.106855961 mi");
    expect(convertGnxSmithUnits("2 kg to lb")).toBe("2 kg = 4.409245244 lb");
    expect(convertGnxSmithUnits("100 c to f")).toBe("100 °C = 212 °F");
    expect(convertGnxSmithUnits("500 ml to l")).toBe("500 mL = 0.5 L");
  });

  it("rejects unknown units and incompatible dimensions", () => {
    expect(convertGnxSmithUnits("5 km to bananas")).toBeNull();
    expect(convertGnxSmithUnits("5 kg to km")).toBeNull();
  });

  it("reports the unit converter as the tool used", () => {
    expect(answerWithGnxSmith("convert 5 km to miles")).toMatchObject({
      reply: "5 km = 3.106855961 mi",
      toolsUsed: ["unit_converter"],
      confidence: "grounded",
    });
  });
});


describe("GNX SMITH authored-example regression benchmark", () => {
  it("answers every exact prompt in the authored conversation corpus", () => {
    const lines = fs.readFileSync("server/gnx-smith/train.jsonl", "utf8").split(/\r?\n/).filter(Boolean);
    expect(lines.length).toBeGreaterThanOrEqual(110);
    for (const [index, line] of lines.entries()) {
      const messages = JSON.parse(line).messages;
      const prompt = messages.findLast((message: { role: string }) => message.role === "user").content;
      const expected = messages.findLast((message: { role: string }) => message.role === "assistant").content;
      const actual = answerWithGnxSmith(prompt);
      expect(actual.reply, `training example ${index + 1}: ${prompt}`).toBe(expected);
    }
  });
});


describe("GNX SMITH paraphrase retrieval benchmark", () => {
  it("recognizes most unseen phrasings of authored concepts without forcing weak matches", () => {
    const prompts = [
      "Could you define a neural network for me?",
      "What does an algorithm mean?",
      "Why would I use an IDE?",
      "How do environment variables work?",
      "What is an API endpoint used for?",
      "Can you explain REST APIs?",
      "What does a 404 HTTP status tell me?",
      "What is a database index used for?",
      "How do pull requests work on GitHub?",
      "Explain responsive design in web development.",
      "How are authentication and authorization different?",
      "Does adding examples to a knowledge base train a model?",
    ];
    const grounded = prompts.filter((prompt) => answerWithGnxSmith(prompt).confidence === "grounded");
    expect(grounded.length).toBeGreaterThanOrEqual(10);
    expect(answerWithGnxSmith("Tell me about the moon").confidence).toBe("limited");
  });
});

describe("GNX SMITH greeting behavior", () => {
  it("answers simple greetings naturally without falling through to knowledge retrieval", () => {
    for (const prompt of ["Hey", "hey!", "Hello", "Hi", "hi there", "Good morning"]) {
      expect(answerWithGnxSmith(prompt)).toMatchObject({
        reply: "Hi! How can I help you today?",
        confidence: "grounded",
        sources: [],
        toolsUsed: ["greeting"],
      });
    }
  });

  it("does not swallow a greeting that contains a real question", () => {
    expect(isGnxSmithGreeting("Hey, what is an API?")).toBe(false);
    expect(answerWithGnxSmith("Hey, what is an API?")).toMatchObject({ confidence: "grounded", reply: expect.stringContaining("two pieces of software") });
  });
});
