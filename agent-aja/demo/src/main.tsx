import { StrictMode, type CSSProperties, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Aja, AjaBot, type BotMood } from "../../screen";

// A stand-in platform: a sidebar (a wall Aja does not walk through) and a page that explains him.
// Aja is mounted once, exactly as a real platform does.

const GREEN = "#1b8354";
const INK = "#173b2d";
const MUTED = "#64746d";

const card: CSSProperties = {
  background: "#fff",
  border: "1px solid #dce8e1",
  borderRadius: 14,
  padding: "14px 16px",
  display: "flex",
  gap: 14,
  alignItems: "flex-start",
};

/** One gesture: his picture, what it is called, and when he does it. */
function Gesture({
  mood,
  walking,
  title,
  children,
}: {
  mood: BotMood;
  walking?: boolean;
  title: string;
  children: ReactNode;
}) {
  return (
    <div style={card}>
      <div style={{ flex: "0 0 auto", width: 80, display: "flex", justifyContent: "center" }}>
        <AjaBot mood={mood} walking={walking} size={84} />
      </div>
      <div>
        <h3 style={{ margin: "2px 0 4px", fontSize: 16, color: INK }}>{title}</h3>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.8, color: "#35493f" }}>{children}</p>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ marginTop: 34 }}>
      <h2 style={{ margin: "0 0 12px", fontSize: 22, color: INK }}>{title}</h2>
      {children}
    </section>
  );
}

const list: CSSProperties = { margin: 0, paddingInlineStart: 22, lineHeight: 2.1, fontSize: 15, color: "#2a3f35" };

function DemoPlatform() {
  return (
    <div style={{ display: "flex", minHeight: "100vh", fontFamily: "system-ui, sans-serif", background: "#fbfbf8" }}>
      {/* file names are left-to-right text inside Arabic sentences */}
      <style>{"code { direction: ltr; unicode-bidi: isolate; }"}</style>
      <aside
        data-app-sidebar
        style={{ width: 200, borderInlineEnd: "1px solid #dce8e1", background: "#fff", padding: 20, flex: "0 0 auto" }}
      >
        <b style={{ color: GREEN }}>المنصة التجريبية</b>
        <p style={{ fontSize: 12, color: MUTED, lineHeight: 1.7 }}>
          هذه القائمة جدار: أجا ما يمشي من خلالها. اسحبه عليها وشوف.
        </p>
      </aside>

      <main style={{ flex: 1, padding: "32px 40px 120px", maxWidth: 980 }}>
        <h1 style={{ margin: 0, fontSize: 34, color: INK }}>أجا</h1>
        <p style={{ margin: "6px 0 0", fontSize: 17, color: GREEN }}>المساعد الذكي لمنصة اكسبلور حائل</p>

        <Section title="من هو؟">
          <p style={{ margin: 0, fontSize: 16, lineHeight: 2, color: "#2a3f35" }}>
            أجا مساعد ذكي لمنصة اكسبلور حائل، سمّي على جبل أجا. يقف في زاوية الصفحة بالثوب والشماغ الأحمر،
            وإذا ضغطت عليه تفتح لك المحادثة، ويشتغل باسمك وبصلاحياتك. الرسمة الحالية مؤقتة وتنتظر رسمة أجا الخاصة.
          </p>
        </Section>

        <Section title="وش يسوي؟">
          <ul style={list}>
            <li>
              <b>يدخل مشي:</b> أول ما تفتح الصفحة يمشي من طرف الشاشة لمكانه ويلوّح بيده ويقول «أنا أجا، محتاج مساعدة؟».
            </li>
            <li>
              <b>يلحق الماوس:</b> رأسه يميل وعيونه تتحرك ناحية المؤشر، ويرمش كل كم ثانية.
            </li>
            <li>
              <b>يلوّح:</b> وهو واقف يلوّح بيده مرة كل 12 إلى 20 ثانية، وإذا حطيت الماوس عليه يلوّح لك (مرة كل 8 ثواني على الأكثر).
            </li>
            <li>
              <b>يفتح المحادثة:</b> إذا ضغطت عليه يمد يده «تفضل» ثم تفتح اللوحة. وفي رأس اللوحة نفس الشخصية بحجم صغير
              تتفاعل مع المحادثة (تفكير، نجاح، خطأ، موافقة).
            </li>
            <li>
              <b>تقدر تنقله:</b> اسحبه لأي مكان وفكّه. يحفظ مكانه ويرجع له في الصفحات الثانية.
            </li>
            <li>
              <b>ما يمشي من القائمة:</b> لو سحبته عليها يوقف عند طرفها، ولو تحركت القائمة عليه (تغيّرت اللغة أو انفتحت) يمشي بعيد
              عنها بهدوء.
            </li>
            <li>
              <b>يطل من الشاشة:</b> اسحبه لحافة الشاشة وفكّه وهو بره الحافة: يمشي ورا الشاشة ويطل منها ويشير لك بيده. يرجع إذا
              ضغطت على راسه، أو مررت الماوس عليه، أو حركته لنفس الحافة، أو بعد 90 ثانية.
            </li>
            <li>
              <b>يبقى في مكانه:</b> ما يطلع من الشاشة لحاله. يروح ورا الحافة بس إذا سحبته لها.
            </li>
            <li>
              <b>ما يسوي:</b> شقلبة، رقص، سقوط، نوم، أو أي حركة بهلوانية. هو موظف رسمي.
            </li>
          </ul>
        </Section>

        <Section title="حركاته وتعابيره">
          <p style={{ margin: "0 0 14px", fontSize: 14, color: MUTED, lineHeight: 1.9 }}>
            كل بطاقة هنا هي الشخصية الحقيقية بالحركة المكتوبة. التلويح والإطلالة والمشي حركات متحركة؛ والباقي وضعيات مع
            تعبير في الوجه (الحواجب والفم والعيون).
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(380px, 1fr))", gap: 12 }}>
            <Gesture mood="idle" title="واقف">
              الوضع الأساسي: ذراعاه مرتخيتان على جنبه، يتنفس بهدوء، وراسه وعيونه تتبع الماوس ويرمش من وقت لوقت.
            </Gesture>
            <Gesture mood="hello" title="يلوّح">
              تلويحة ودودة بيده اليمنى: ترتفع وتهتز ثلاث مرات وتنزل. عند دخوله، وعند مرور الماوس عليه، وكل فترة وهو واقف،
              وعند رجوعه من الغياب.
            </Gesture>
            <Gesture mood="wave" title="يومئ برأسه">
              إذا بقي الماوس عليه بعد التلويحة، يومئ برأسه إيماءة خفيفة ويبتسم.
            </Gesture>
            <Gesture mood="happy" title="نجاح">
              بعد رد ناجح: يومئ برأسه شكرًا ويبتسم (فمه عريض وعيونه ضاقت قليلًا).
            </Gesture>
            <Gesture mood="sad" title="اعتذار">
              لما يصير خطأ: حاجباه ينزلان من الداخل، فمه منحني، وينحني برأسه كأنه يعتذر.
            </Gesture>
            <Gesture mood="thinking" title="يفكر">
              وهو يشتغل على طلبك: يرفع يده لذقنه وعيونه تطالع فوق وجنب، وحاجب مرفوع.
            </Gesture>
            <Gesture mood="watch" title="ينظر لساعته">
              إذا طوّل الرد أكثر من 10 ثواني يرفع ساعده وينظر لمعصمه ورأسه يميل، ثم يرجع للتفكير، ويكررها كل فترة.
            </Gesture>
            <Gesture mood="offer" title="تفضل">
              يمد يده المفتوحة: قبل ما تفتح المحادثة (يشير لها)، وعلى بطاقة الموافقة في رأس اللوحة وهي تنتظر ردك. إذا كان في
              النصف الأيمن من الشاشة يمدها للجهة الثانية، ناحية الوسط.
            </Gesture>
            <Gesture mood="beckon" title="يطل ويشير بيده">
              لما يكون ورا حافة الشاشة: يظهر راسه وكتفه وبطاقته ويده ترتفع وتناديك باستمرار، وعيونه تطالع داخل الشاشة.
            </Gesture>
            <Gesture mood="idle" walking title="يمشي">
              بسرعة ثابتة تناسب المسافة: القدمين تتقدم باتجاه مشيه وتنزل وتنسحب تحته، وجسمه يرتفع قليلًا ويميل إلى القدم
              اللي تحمله، وأذرعه تتأرجح عكس رجليه، ويميل بجسمه ناحية وجهته.
            </Gesture>
            <Gesture mood="surprised" title="مستغرب">
              تعبير فقط: عيونه أوسع وحاجباه عاليان وفمه مفتوح.
            </Gesture>
          </div>
        </Section>

        <Section title="جرّبه الحين">
          <ul style={list}>
            <li>لا تسوي شي: يبقى في مكانه ويلوّح من وقت لوقت.</li>
            <li>حرّك الماوس حوله: راسه وعيونه تلحقك.</li>
            <li>حط الماوس عليه: يلوّح لك.</li>
            <li>اضغط عليه: يمد يده «تفضل» وتفتح المحادثة.</li>
            <li>اسحبه على القائمة اللي على اليمين: يوقف عندها.</li>
            <li>اسحبه لحافة الشاشة اليسار وفكّه: يطل منها ويناديك.</li>
          </ul>
        </Section>

        <Section title="ملفاته">
          <p style={{ margin: 0, fontSize: 14, lineHeight: 2, color: "#35493f" }}>
            الكود في <code>screen/</code>: <code>aja-bot.tsx</code> يرسمه ويختار الحركة والتعبير حسب حالته،
            <code> aja-companion.tsx</code> يحركه على الشاشة (المشي والسحب والطلوع والرجوع)، و<code>aja.css</code>
            للخطوات وإيماءة الرأس والإطلالة. الرسمات في <code>aja-mascot-*.svg</code>، واحدة لكل حركة.
          </p>
        </Section>
      </main>

      <Aja
        platform="المنصة التجريبية"
        agentUrl={import.meta.env.VITE_AJA_AGENT_URL ?? "http://127.0.0.1:8100"}
        history="server"
        briefing
        readScreen
        notice="أهلا! أنا أجا، جربني 😊"
        onOpenLink={(url) => alert(`هنا تنتقل المنصة إلى: ${url}`)}
      />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DemoPlatform />
  </StrictMode>,
);

