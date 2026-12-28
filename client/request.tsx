// A permission request or a question, answered without leaving the orbit.
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { allAnswered, answersOf, type Choice, questionsOf, subjectOf } from "./permission";

type Theme = PluginScreenProps["theme"];

function Button(props: { title: string; primary?: boolean; disabled?: boolean; theme: Theme; onPress(): void }) {
  const { foreground, surface0 } = props.theme.colors;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.disabled}
      onPress={props.onPress}
      style={{
        flexGrow: 1,
        alignItems: "center",
        paddingVertical: 9,
        paddingHorizontal: 12,
        borderRadius: 14,
        opacity: props.disabled ? 0.45 : 1,
        backgroundColor: props.primary ? "#20744a" : surface0,
      }}
    >
      <Text style={{ color: props.primary ? "#fafafa" : foreground, fontSize: 14 }}>{props.title}</Text>
    </Pressable>
  );
}

export function RequestView({ request, theme, busy, respond }: {
  request: any;
  theme: Theme;
  busy: boolean;
  respond(response: any): void;
}) {
  const { foreground, foregroundMuted, surface0 } = theme.colors;
  const [choices, setChoices] = useState<Choice[]>([]);
  const questions = request.kind === "question" ? questionsOf(request.input) : [];
  const choose = (i: number, change: (choice: Choice) => Choice) =>
    setChoices((all) => {
      const next = [...all];
      next[i] = change(next[i] ?? { picked: [], other: "" });
      return next;
    });
  const title = { color: foreground, fontSize: 14, fontWeight: "600" as const };

  if (questions.length)
    return (
      <View style={{ gap: 8 }}>
        {questions.map((q, i) => (
          <View key={q.question} style={{ gap: 6 }}>
            <Text style={title}>{q.question}</Text>
            {q.options.map((option, n) => {
              const on = !!choices[i]?.picked.includes(n);
              return (
                <Pressable
                  key={option.label}
                  accessibilityRole={q.multiSelect ? "checkbox" : "radio"}
                  accessibilityState={{ checked: on }}
                  onPress={() =>
                    choose(i, (c) => ({
                      other: q.multiSelect ? c.other : "",
                      picked: q.multiSelect ? (on ? c.picked.filter((p) => p !== n) : [...c.picked, n]) : [n],
                    }))
                  }
                  style={{ borderRadius: 12, borderWidth: 1, borderColor: on ? "#3ecf6e" : "transparent", backgroundColor: surface0, paddingHorizontal: 12, paddingVertical: 8 }}
                >
                  <Text style={{ color: foreground, fontSize: 14 }}>{option.label}</Text>
                  {option.description ? <Text style={{ color: foregroundMuted, fontSize: 12 }}>{option.description}</Text> : null}
                </Pressable>
              );
            })}
            <TextInput
              value={choices[i]?.other ?? ""}
              onChangeText={(other) => choose(i, (c) => ({ other, picked: q.multiSelect ? c.picked : [] }))}
              placeholder={q.options.length ? "Other…" : "Type your answer…"}
              placeholderTextColor={foregroundMuted}
              style={{ color: foreground, fontSize: 16, backgroundColor: surface0, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 }}
            />
          </View>
        ))}
        <View style={{ flexDirection: "row", gap: 6 }}>
          <Button title="Dismiss" theme={theme} disabled={busy} onPress={() => respond({ behavior: "deny", message: "Dismissed by user" })} />
          <Button
            title="Submit"
            primary
            theme={theme}
            disabled={busy || !allAnswered(questions, choices)}
            onPress={() => respond({ behavior: "allow", updatedInput: { ...request.input, answers: answersOf(questions, choices) } })}
          />
        </View>
      </View>
    );

  const subject = subjectOf(request);
  const actions: any[] = request.actions?.length
    ? request.actions
    : [
        { label: request.kind === "plan" ? "Reject" : "Deny", behavior: "deny" },
        { label: request.kind === "plan" ? "Implement" : "Allow", behavior: "allow", variant: "primary" },
      ];
  return (
    <View style={{ gap: 8 }}>
      <Text style={title}>{request.title ?? request.name}</Text>
      {request.kind === "plan" && subject ? (
        <Markdown>{subject}</Markdown>
      ) : subject ? (
        <Text selectable style={{ color: foregroundMuted, fontSize: 12, fontFamily: "monospace", backgroundColor: surface0, borderRadius: 10, padding: 8 }}>
          {subject}
        </Text>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {actions.map((action) => (
          <Button
            key={action.id ?? action.label}
            title={action.label}
            primary={action.variant === "primary"}
            theme={theme}
            disabled={busy}
            onPress={() => respond({ behavior: action.behavior, ...(action.id ? { selectedActionId: action.id } : {}) })}
          />
        ))}
      </View>
    </View>
  );
}
