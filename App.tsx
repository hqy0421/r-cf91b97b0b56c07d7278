import { useEffect, useState, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Capture } from "./src/field/Capture.tsx";
import { Conditions } from "./src/field/Conditions.tsx";
import { Review } from "./src/field/Review.tsx";
import { Transfers } from "./src/field/Transfers.tsx";
import { Action, colors, errorText, ui } from "./src/field/design.tsx";
import { sampleWorkbook } from "./src/journal/sample.ts";
import { openWorkbook } from "./src/journal/workbook.ts";
import type { Session } from "./src/journal/workbook.ts";

import { PlateLibrary } from "./src/field/PlateLibrary.tsx";
import { ClimateStudy } from "./src/field/ClimateStudy.tsx";
import { CustodyRegister } from "./src/field/CustodyRegister.tsx";
import { ActivityRegister } from "./src/field/ActivityRegister.tsx";
import { InspectionRounds } from "./src/field/InspectionRounds.tsx";
import { ExcursionReview } from "./src/field/ExcursionReview.tsx";
import { JourneyView } from "./src/field/JourneyView.tsx";
import { CareRegister } from "./src/field/CareRegister.tsx";
import { ComparisonHistory } from "./src/field/ComparisonHistory.tsx";

const tabs = ["Capture", "Reinspect", "Transfer", "Conditions", "Tools"] as const;
const tools = ["Photo library", "Comparison history", "Environment", "Excursions", "Custody register", "Journey", "Activity", "Rounds", "Care actions"] as const;

function FieldBook({ session }: { session: Session }) {
  const book = useSyncExternalStore(session.subscribe, session.snapshot);
  const [objectId, setObjectId] = useState(book.objects[0].id);
  const [tab, setTab] = useState<(typeof tabs)[number]>("Reinspect");
  const [tool, setTool] = useState<(typeof tools)[number]>("Photo library");
  const object = book.objects.find(item => item.id === objectId) ?? book.objects[0];
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Text style={styles.product}>ConserveField</Text>
        <Text style={styles.subtitle}>{object.accession} · {object.title}</Text>
      </View>
      <View style={ui.row}>
        {book.objects.map(item => (
          <Action key={item.id} text={item.title} selected={item.id === object.id} onPress={() => setObjectId(item.id)} />
        ))}
      </View>
      <View style={ui.row}>
        {tabs.map(item => <Action key={item} text={item} selected={tab === item} onPress={() => setTab(item)} />)}
      </View>
      <View key={`${object.id}/${tab}`}>
        {tab === "Capture" && <Capture object={object} session={session} />}
        {tab === "Reinspect" && <Review object={object} book={book} />}
        {tab === "Transfer" && <Transfers object={object} book={book} session={session} />}
        {tab === "Conditions" && <Conditions object={object} book={book} session={session} />}
        {tab === "Tools" && <View style={ui.stack}>
          <View style={ui.row} accessibilityLabel="Workbook tools">
            {tools.map((item) => <Action key={item} text={item} selected={item === tool} onPress={() => setTool(item)} />)}
          </View>
          {tool === "Photo library" && <PlateLibrary object={object} book={book} />}
          {tool === "Comparison history" && <ComparisonHistory object={object} book={book} />}
          {tool === "Environment" && <ClimateStudy object={object} book={book} />}
          {tool === "Excursions" && <ExcursionReview object={object} book={book} />}
          {tool === "Journey" && <JourneyView object={object} book={book} />}
          {tool === "Custody register" && <CustodyRegister object={object} book={book} />}
          {tool === "Activity" && <ActivityRegister object={object} book={book} />}
          {tool === "Rounds" && <InspectionRounds object={object} book={book} session={session} />}
          {tool === "Care actions" && <CareRegister object={object} book={book} session={session} />}
        </View>}
      </View>
    </ScrollView>
  );
}

export default function App() {
  const [session, setSession] = useState<Session>();
  const [failure, setFailure] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    openWorkbook(AsyncStorage, sampleWorkbook).then(
      value => { if (active) setSession(value); },
      error => { if (active) setFailure(errorText(error)); },
    );
    return () => { active = false; };
  }, [attempt]);

  if (session) return <FieldBook session={session} />;
  return (
    <View style={styles.launch}>
      <Text style={ui.title}>ConserveField</Text>
      {failure ? (
        <>
          <Text style={ui.error} accessibilityRole="alert">{failure}</Text>
          <Action text="Retry local workbook" onPress={() => { setFailure(""); retry(attempt + 1); }} />
        </>
      ) : <ActivityIndicator accessibilityLabel="Loading local workbook" color={colors.accent} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  container: { width: "100%", maxWidth: 700, alignSelf: "center", gap: 16, paddingHorizontal: 16, paddingTop: 55, paddingBottom: 40 },
  header: { padding: 18, borderRadius: 12, backgroundColor: colors.accent, gap: 5 },
  product: { color: colors.card, fontWeight: "700", fontSize: 27 },
  subtitle: { color: colors.light, fontSize: 16 },
  launch: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: colors.paper, padding: 20, gap: 18 },
});
