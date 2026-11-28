//! iPoker Network hand histories (both PokerTracker 4 text exports and native client XML).

use chrono::NaiveDateTime;

use super::{clean_lines, content_id, entry_cost, join_lines, parse_i32, regex, split_hands_by_separator, HandParser};
use crate::models::{BlindsInfo, ParseResult, ParsedHand, PlayerInfo};
use crate::util::eq_ic;

const TXT_HAND_SEPARATOR: &str = "GAME #";
const XML_HAND_SEPARATOR: &str = "<game ";

pub struct IpokerParser;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Street {
    Preflop,
    Flop,
    Turn,
    River,
}

impl Street {
    fn as_upper(self) -> &'static str {
        match self {
            Street::Preflop => "PREFLOP",
            Street::Flop => "FLOP",
            Street::Turn => "TURN",
            Street::River => "RIVER",
        }
    }
}

#[derive(Clone)]
enum RawActionKind {
    PostSb(f64, bool),
    PostBb(f64, bool),
    PostAnte(f64, bool),
    Fold,
    Check,
    Call(f64),
    Bet(f64),
    RaiseTo(f64),
    AllIn(f64),
}

struct RawAction {
    street: Street,
    player: String,
    kind: RawActionKind,
}

#[derive(Default)]
struct SeatBuilder {
    seat_number: i32,
    name: String,
    stack: f64,
    is_dealer: bool,
    is_hero: bool,
    cards: String,
    chips_won: f64,
}

#[derive(Default)]
struct HandDraft {
    hand_id: Option<String>,
    game_id: Option<String>,
    game_name: Option<String>,
    table_id: Option<String>,
    date_time: Option<String>,
    currency: Option<String>,
    buy_in: f64,
    rake_per_player: Option<f64>,
    prize_pool: f64,
    multiplier: i32,
    position: i32,
    sb: f64,
    bb: f64,
    ante: Option<f64>,
    total_pot: f64,
    rake: f64,
    flop: Option<String>,
    turn: Option<String>,
    river: Option<String>,
    went_to_showdown: bool,
    seats: Vec<SeatBuilder>,
    actions: Vec<RawAction>,
    raw_text: String,
}

#[derive(Default)]
struct XmlSessionMeta {
    game_id: Option<String>,
    game_name: Option<String>,
    table_id: Option<String>,
    hero_name: Option<String>,
    currency: Option<String>,
    buy_in: f64,
    rake_per_player: Option<f64>,
    prize_pool: f64,
    position: i32,
}

impl HandParser for IpokerParser {
    fn room_name(&self) -> &'static str {
        "iPoker"
    }

    fn parser_version(&self) -> u32 {
        1
    }

    fn hand_separator(&self) -> &'static str {
        TXT_HAND_SEPARATOR
    }

    fn hand_separator_for(&self, content: &str) -> &'static str {
        if is_xml_format(content) {
            XML_HAND_SEPARATOR
        } else {
            TXT_HAND_SEPARATOR
        }
    }

    fn detect_format(&self, content: &str) -> bool {
        (content.contains("GAME #") && content.contains("Table Info:"))
            || content.contains("<session sessioncode=")
            || content.contains("<game gamecode=")
    }

    fn split_blocks(&self, content: &str) -> Vec<String> {
        if is_xml_format(content) {
            split_xml_games(content)
        } else {
            split_hands_by_separator(content, TXT_HAND_SEPARATOR)
        }
    }

    fn file_context(&self, content: &str) -> Option<String> {
        if !is_xml_format(content) {
            return None;
        }
        let start = content.find("<general>")?;
        let end = content[start..].find("</general>")? + start + "</general>".len();
        Some(content[start..end].to_string())
    }

    fn parse_file(&self, content: &str) -> ParseResult {
        let context = self.file_context(content);
        let hands = self
            .split_blocks(content)
            .into_iter()
            .filter_map(|block| self.parse_hand_with_context(&block, context.as_deref()))
            .collect();
        ParseResult::ok(hands)
    }

    fn parse_hand(&self, hand_text: &str) -> Option<ParsedHand> {
        self.parse_hand_with_context(hand_text, None)
    }

    fn parse_hand_with_context(&self, hand_text: &str, context: Option<&str>) -> Option<ParsedHand> {
        if is_xml_format(hand_text) {
            parse_xml_hand(hand_text, context)
        } else {
            parse_txt_hand(hand_text)
        }
    }
}

fn is_xml_format(content: &str) -> bool {
    let trimmed = content.trim_start_matches('\u{feff}').trim_start();
    trimmed.starts_with('<')
        || content.contains("<session sessioncode=")
        || content.contains("<game gamecode=")
}

fn split_xml_games(content: &str) -> Vec<String> {
    let mut blocks = Vec::new();
    let mut pos = 0;
    while let Some(rel_start) = content[pos..].find("<game ") {
        let start = pos + rel_start;
        let next_start = content[start + 6..].find("<game ").map(|i| start + 6 + i);
        let end = match (content[start..].find("</game>"), next_start) {
            (Some(close), Some(next)) if start + close + "</game>".len() <= next => start + close + "</game>".len(),
            (Some(close), None) => start + close + "</game>".len(),
            (_, Some(next)) => next,
            (None, None) => content.len(),
        };
        let block = content[start..end].trim();
        if !block.is_empty() {
            blocks.push(block.to_string());
        }
        pos = end;
    }
    blocks
}

// -------------------------------------------------------------------------------------------------
// Text export parser (`GAME #...`)
// -------------------------------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq)]
enum TxtSection {
    Header,
    Preflop,
    Flop,
    Turn,
    River,
    Summary,
}

impl TxtSection {
    fn street(self) -> Option<Street> {
        match self {
            TxtSection::Header | TxtSection::Preflop => Some(Street::Preflop),
            TxtSection::Flop => Some(Street::Flop),
            TxtSection::Turn => Some(Street::Turn),
            TxtSection::River => Some(Street::River),
            TxtSection::Summary => None,
        }
    }
}

fn parse_txt_hand(hand_text: &str) -> Option<ParsedHand> {
    let lines = clean_lines(hand_text);
    if lines.is_empty() || !lines[0].starts_with("GAME #") {
        return None;
    }

    let mut draft = HandDraft { raw_text: join_lines(&lines) + "\n", ..HandDraft::default() };
    let mut section = TxtSection::Header;
    let mut shows_seen = false;

    for line in &lines {
        if line.starts_with("*** HOLE CARDS ***") {
            section = TxtSection::Preflop;
            continue;
        }
        if line.starts_with("*** FLOP ***") {
            section = TxtSection::Flop;
            if let Some(cards) = extract_bracket_cards(line) {
                draft.flop = Some(cards);
            }
            continue;
        }
        if line.starts_with("*** TURN ***") {
            section = TxtSection::Turn;
            if let Some(cards) = extract_bracket_cards(line) {
                draft.turn = Some(cards);
            }
            continue;
        }
        if line.starts_with("*** RIVER ***") {
            section = TxtSection::River;
            if let Some(cards) = extract_bracket_cards(line) {
                draft.river = Some(cards);
            }
            continue;
        }
        if line.starts_with("*** SUMMARY ***") {
            section = TxtSection::Summary;
            continue;
        }

        if section == TxtSection::Header {
            if parse_txt_header_line(line, &mut draft) {
                continue;
            }
            if let Some(seat) = parse_txt_seat_line(line) {
                draft.seats.push(seat);
                continue;
            }
        }

        if section == TxtSection::Preflop {
            if let Some(c) = regex!(r"^Dealt to\s+(?<name>.+?)\s+\[(?<cards>[^\]]+)\]").captures(line) {
                let name = c["name"].trim();
                let cards = normalize_cards(&c["cards"]);
                if let Some(seat) = draft.seats.iter_mut().find(|s| eq_ic(&s.name, name)) {
                    seat.is_hero = true;
                    if !cards.is_empty() {
                        seat.cards = cards;
                    }
                }
                continue;
            }
        }

        if section == TxtSection::Summary {
            parse_txt_summary_line(line, &mut draft, &mut shows_seen);
            continue;
        }

        if let Some(street) = section.street() {
            if let Some((player, rest)) = split_player_line(line, &draft.seats) {
                if let Some(kind) = parse_txt_action(rest) {
                    draft.actions.push(RawAction { street, player, kind });
                }
            }
        }
    }

    if draft.seats.is_empty() {
        return None;
    }
    draft.went_to_showdown = shows_seen;
    Some(finalize_hand(draft))
}

fn parse_txt_header_line(line: &str, draft: &mut HandDraft) -> bool {
    if let Some(c) = regex!(r"^GAME #(?<id>\d+)\b.*?(?<date>\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})(?:/\S+)?\s*$").captures(line) {
        draft.hand_id = Some(c["id"].to_string());
        draft.date_time = format_date_time(&c["date"]);
        return true;
    }
    if line.starts_with("Table Info:") {
        if let Some(c) = regex!(r"Blinds:\s*(?<sb>\d+(?:[.,]\d+)?)\s*/\s*(?<bb>\d+(?:[.,]\d+)?)").captures(line) {
            draft.sb = parse_amount(&c["sb"]);
            draft.bb = parse_amount(&c["bb"]);
        }
        if let Some(c) = regex!(r"(?i)Ante:\s*(?<ante>\d+(?:[.,]\d+)?)").captures(line) {
            draft.ante = Some(parse_amount(&c["ante"]));
        }
        return true;
    }
    if let Some(c) = regex!(
        r"^Table\s+.+?,\s*(?<tableId>\d+),\s*(?<gameId>\d+)\s*\(Tournament:\s*(?<tName>.+?)\s+Buy-In:\s*(?<buyin>[^)]+)\)"
    )
    .captures(line)
    {
        draft.table_id = Some(c["tableId"].to_string());
        draft.game_id = Some(c["gameId"].to_string());
        draft.game_name = Some(c["tName"].trim().to_string());
        let buyin_raw = c["buyin"].trim();
        draft.currency = detect_currency(buyin_raw).map(str::to_string);
        let (buy_in, fee) = parse_buyin_parts(buyin_raw);
        draft.buy_in = buy_in;
        draft.rake_per_player = fee;
        return true;
    }
    false
}

fn parse_txt_seat_line(line: &str) -> Option<SeatBuilder> {
    let c = regex!(r"^Seat\s+(?<seat>\d+):\s*(?<name>.+?)\s*\((?<stack>[^)]+?)\s+in\s+chips\)(?<tail>.*)$").captures(line)?;
    let tail = &c["tail"];
    Some(SeatBuilder {
        seat_number: parse_i32(&c["seat"]),
        name: c["name"].trim().to_string(),
        stack: parse_amount(&c["stack"]),
        is_dealer: tail.contains("DEALER"),
        ..SeatBuilder::default()
    })
}

fn parse_txt_action(rest: &str) -> Option<RawActionKind> {
    let trimmed = rest.trim();
    let lower = trimmed.to_ascii_lowercase();
    let allin = lower.contains("allin") || lower.contains("all-in");

    if lower.starts_with("post sb") {
        Some(RawActionKind::PostSb(first_amount_in(trimmed)?, allin))
    } else if lower.starts_with("post bb") {
        Some(RawActionKind::PostBb(first_amount_in(trimmed)?, allin))
    } else if lower.starts_with("post ante") {
        Some(RawActionKind::PostAnte(first_amount_in(trimmed)?, allin))
    } else if lower == "fold" || lower.starts_with("fold ") {
        Some(RawActionKind::Fold)
    } else if lower == "check" || lower.starts_with("check ") {
        Some(RawActionKind::Check)
    } else if lower.starts_with("call") {
        Some(RawActionKind::Call(first_amount_in(trimmed)?))
    } else if lower.starts_with("bet") {
        Some(RawActionKind::Bet(first_amount_in(trimmed)?))
    } else if lower.starts_with("raise") {
        Some(RawActionKind::RaiseTo(first_amount_in(trimmed)?))
    } else if lower.starts_with("allin") || lower.starts_with("all-in") {
        Some(RawActionKind::AllIn(first_amount_in(trimmed)?))
    } else {
        None
    }
}

fn parse_txt_summary_line(line: &str, draft: &mut HandDraft, shows_seen: &mut bool) {
    if line.starts_with("Total pot") {
        if let Some(c) = regex!(r"Total pot\s+([^\s]+)").captures(line) {
            if draft.currency.is_none() {
                draft.currency = detect_currency(&c[1]).map(str::to_string);
            }
            draft.total_pot = parse_amount(&c[1]);
        }
        if let Some(c) = regex!(r"Rake\s+([^\s]+)").captures(line) {
            draft.rake = parse_amount(&c[1]);
        }
        return;
    }

    let Some((player, rest)) = split_player_line(line, &draft.seats) else { return };
    if let Some(cards_raw) = rest.strip_prefix("Shows [").and_then(|s| s.split(']').next()) {
        *shows_seen = true;
        let cards = normalize_cards(cards_raw);
        if let Some(seat) = draft.seats.iter_mut().find(|s| eq_ic(&s.name, &player)) {
            if !cards.is_empty() {
                seat.cards = cards;
            }
        }
    } else if let Some(cards_raw) = rest.strip_prefix("Mucks [").and_then(|s| s.split(']').next()) {
        let cards = normalize_cards(cards_raw);
        if let Some(seat) = draft.seats.iter_mut().find(|s| eq_ic(&s.name, &player)) {
            if seat.cards.is_empty() && !cards.is_empty() {
                seat.cards = cards;
            }
        }
    } else if let Some(amt_raw) = rest.strip_prefix("wins ") {
        let amt = parse_amount(amt_raw);
        if let Some(seat) = draft.seats.iter_mut().find(|s| eq_ic(&s.name, &player)) {
            seat.chips_won += amt;
        }
    }
}

fn split_player_line<'a>(line: &'a str, seats: &[SeatBuilder]) -> Option<(String, &'a str)> {
    // Match against known seat names first so colons inside nicknames do not split the name.
    for seat in seats {
        if line.len() > seat.name.len() + 2
            && line.is_char_boundary(seat.name.len())
            && eq_ic(&line[..seat.name.len()], &seat.name)
            && line[seat.name.len()..].starts_with(": ")
        {
            return Some((seat.name.clone(), line[seat.name.len() + 2..].trim()));
        }
    }
    let (name, rest) = line.split_once(": ")?;
    Some((name.trim().to_string(), rest.trim()))
}

// -------------------------------------------------------------------------------------------------
// Native iPoker XML parser (`<session>` / `<game>`)
// -------------------------------------------------------------------------------------------------

fn parse_xml_hand(hand_text: &str, context: Option<&str>) -> Option<ParsedHand> {
    let game_start = hand_text.find("<game ")?;
    let game_end = hand_text[game_start..].find("</game>").map(|i| game_start + i + "</game>".len())?;
    let game_xml = &hand_text[game_start..game_end];

    let session_general = context
        .or_else(|| {
            let s = hand_text.find("<general>")?;
            if s < game_start {
                let e = hand_text[s..].find("</general>")? + s + "</general>".len();
                Some(&hand_text[s..e])
            } else {
                None
            }
        })
        .map(parse_xml_session_meta)
        .unwrap_or_default();

    let mut draft = HandDraft {
        hand_id: xml_attr(game_xml, "gamecode"),
        game_id: session_general.game_id,
        game_name: session_general.game_name,
        table_id: session_general.table_id,
        currency: session_general.currency,
        buy_in: session_general.buy_in,
        rake_per_player: session_general.rake_per_player,
        prize_pool: session_general.prize_pool,
        position: session_general.position,
        raw_text: game_xml.trim().to_string() + "\n",
        ..HandDraft::default()
    };
    if draft.buy_in > 0.0 && draft.prize_pool > 0.0 {
        draft.multiplier = i32::max(1, (draft.prize_pool / draft.buy_in).round() as i32);
    }

    if let Some(gen) = xml_inner(game_xml, "general") {
        if let Some(date) = xml_tag_text(gen, "startdate") {
            draft.date_time = format_date_time(&date);
        }
        if let Some(sb) = xml_tag_text(gen, "smallblind") {
            draft.sb = parse_amount(&sb);
        }
        if let Some(bb) = xml_tag_text(gen, "bigblind") {
            draft.bb = parse_amount(&bb);
        }
        if let Some(players_xml) = xml_inner(gen, "players") {
            for tag in xml_self_or_open_tags(players_xml, "player") {
                let name = xml_attr(tag, "name").unwrap_or_default();
                if name.is_empty() {
                    continue;
                }
                let reg_code = xml_attr(tag, "reg_code").unwrap_or_default();
                let is_hero = !reg_code.is_empty() || session_general.hero_name.as_deref().is_some_and(|h| eq_ic(h, &name));
                let chips_won = xml_attr(tag, "win").map_or(0.0, |w| parse_amount(&w));
                draft.total_pot += chips_won;
                draft.seats.push(SeatBuilder {
                    seat_number: xml_attr(tag, "seat").map_or(0, |s| parse_i32(&s)),
                    name,
                    stack: xml_attr(tag, "chips").map_or(0.0, |c| parse_amount(&c)),
                    is_dealer: xml_attr(tag, "dealer").as_deref() == Some("1"),
                    is_hero,
                    chips_won,
                    ..SeatBuilder::default()
                });
            }
        }
    }

    if draft.seats.is_empty() {
        return None;
    }

    let mut pos = 0;
    while let Some(rel) = game_xml[pos..].find("<round ") {
        let start = pos + rel;
        let Some(end_rel) = game_xml[start..].find("</round>") else { break };
        let round_xml = &game_xml[start..start + end_rel + "</round>".len()];
        pos = start + end_rel + "</round>".len();

        let round_no = xml_attr(round_xml, "no").unwrap_or_default();
        let street = match round_no.as_str() {
            "0" | "1" => Street::Preflop,
            "2" => Street::Flop,
            "3" => Street::Turn,
            "4" => Street::River,
            _ => continue,
        };

        for (attrs, body) in xml_elements(round_xml, "cards") {
            let kind = xml_attr(attrs, "type").unwrap_or_default();
            let cards = normalize_cards(body);
            match kind.as_str() {
                "Pocket" => {
                    if let Some(player) = xml_attr(attrs, "player") {
                        if !cards.is_empty() {
                            if let Some(seat) = draft.seats.iter_mut().find(|s| eq_ic(&s.name, &player)) {
                                seat.cards = cards;
                            }
                        }
                    }
                }
                "Flop" if !cards.is_empty() => draft.flop = Some(cards),
                "Turn" if !cards.is_empty() => draft.turn = Some(cards),
                "River" if !cards.is_empty() => draft.river = Some(cards),
                _ => {}
            }
        }

        for tag in xml_self_or_open_tags(round_xml, "action") {
            let Some(player) = xml_attr(tag, "player") else { continue };
            let action_type = xml_attr(tag, "type").unwrap_or_default();
            let sum = xml_attr(tag, "sum").map_or(0.0, |s| parse_amount(&s));
            let kind = match action_type.as_str() {
                "0" => RawActionKind::Fold,
                "1" => RawActionKind::PostSb(sum, false),
                "2" => RawActionKind::PostBb(sum, false),
                "3" => RawActionKind::Call(sum),
                "4" => RawActionKind::Check,
                "5" => RawActionKind::Bet(sum),
                "7" => RawActionKind::AllIn(sum),
                "15" => RawActionKind::PostAnte(sum, false),
                "23" => RawActionKind::RaiseTo(sum),
                _ => continue,
            };
            draft.actions.push(RawAction { street, player, kind });
        }
    }

    Some(finalize_hand(draft))
}

fn parse_xml_session_meta(general: &str) -> XmlSessionMeta {
    let mut meta = XmlSessionMeta::default();
    meta.game_id = xml_tag_text(general, "tournamentcode").filter(|s| !s.is_empty());
    meta.game_name = xml_tag_text(general, "tournamentname").filter(|s| !s.is_empty());
    if let Some(table_name) = xml_tag_text(general, "tablename") {
        // "Twister 2€, 1218544661" -> "1218544661" so table_id matches the TXT export.
        let id = table_name.rsplit_once(',').map_or(table_name.as_str(), |(_, right)| right).trim();
        meta.table_id = Some(id.to_string());
    }
    meta.hero_name = xml_tag_text(general, "nickname").filter(|s| !s.is_empty());
    meta.currency = xml_tag_text(general, "currency").filter(|s| !s.is_empty());

    if let Some(buyin) = xml_tag_text(general, "buyin") {
        let (cost, fee) = parse_buyin_parts(&buyin);
        meta.buy_in = cost;
        meta.rake_per_player = fee;
    }
    if meta.buy_in <= 0.0 {
        if let Some(total) = xml_tag_text(general, "totalbuyin") {
            meta.buy_in = parse_amount(&total);
        }
    }
    if let Some(reward) = xml_tag_text(general, "rewarddrawn") {
        meta.prize_pool = parse_amount(&reward);
    }
    if let Some(place) = xml_tag_text(general, "place") {
        if let Ok(p) = place.trim().parse::<i32>() {
            meta.position = p;
        }
    }
    meta
}

// -------------------------------------------------------------------------------------------------
// Shared hand finalization (actions, stack-based all-in detection, uncalled bets, positions)
// -------------------------------------------------------------------------------------------------

fn finalize_hand(mut draft: HandDraft) -> ParsedHand {
    let n = draft.seats.len();
    let mut players: Vec<PlayerInfo> = draft
        .seats
        .iter()
        .map(|s| PlayerInfo {
            name: s.name.clone(),
            stack: s.stack,
            is_hero: s.is_hero,
            cards: s.cards.clone(),
            chips_won: s.chips_won,
            ..PlayerInfo::default()
        })
        .collect();

    let mut button_seat = None;
    for (idx, seat) in draft.seats.iter().enumerate() {
        if seat.is_dealer {
            players[idx].position = "BTN".into();
            button_seat = Some(seat.seat_number);
        }
    }

    let mut prev_invested = vec![0.0_f64; n];
    let mut street_invested = vec![0.0_f64; n];
    let mut current_street = Street::Preflop;
    let mut cur_max = 0.0_f64;
    let mut all_in_street: Option<String> = None;
    let mut preflop_lines = Vec::new();
    let mut flop_lines = Vec::new();
    let mut turn_lines = Vec::new();
    let mut river_lines = Vec::new();

    for action in &draft.actions {
        if action.street != current_street {
            for i in 0..n {
                prev_invested[i] += street_invested[i];
                street_invested[i] = 0.0;
            }
            current_street = action.street;
            cur_max = 0.0;
        }

        let Some(idx) = players.iter().position(|p| eq_ic(&p.name, &action.player)) else { continue };
        let name = players[idx].name.clone();
        let stack = players[idx].stack;

        let mut push_line = |street: Street, line: String| match street {
            Street::Preflop => preflop_lines.push(line),
            Street::Flop => flop_lines.push(line),
            Street::Turn => turn_lines.push(line),
            Street::River => river_lines.push(line),
        };

        let mut explicit_allin = false;
        let line = match action.kind {
            RawActionKind::PostSb(amt, is_allin) => {
                explicit_allin = is_allin;
                street_invested[idx] += amt;
                cur_max = cur_max.max(street_invested[idx]);
                players[idx].position = "SB".into();
                format!("{name}: Posts SB {}", format_amount(amt))
            }
            RawActionKind::PostBb(amt, is_allin) => {
                explicit_allin = is_allin;
                street_invested[idx] += amt;
                cur_max = cur_max.max(street_invested[idx]);
                players[idx].position = "BB".into();
                format!("{name}: Posts BB {}", format_amount(amt))
            }
            RawActionKind::PostAnte(amt, is_allin) => {
                explicit_allin = is_allin;
                prev_invested[idx] += amt;
                draft.ante.get_or_insert(amt);
                format!("{name}: Posts ante {}", format_amount(amt))
            }
            RawActionKind::Fold => {
                players[idx].folded = true;
                format!("{name}: Folds")
            }
            RawActionKind::Check => format!("{name}: Checks"),
            RawActionKind::Call(amt) => {
                street_invested[idx] += amt;
                format!("{name}: Calls {}", format_amount(amt))
            }
            RawActionKind::Bet(amt) => {
                street_invested[idx] += amt;
                cur_max = cur_max.max(street_invested[idx]);
                format!("{name}: Bets {}", format_amount(amt))
            }
            RawActionKind::RaiseTo(to_amt) => {
                street_invested[idx] = to_amt;
                cur_max = cur_max.max(to_amt);
                format!("{name}: Raises to {}", format_amount(to_amt))
            }
            RawActionKind::AllIn(amt) => {
                explicit_allin = true;
                let new_total = street_invested[idx] + amt;
                if cur_max <= 0.0 {
                    street_invested[idx] = new_total;
                    cur_max = new_total;
                    format!("{name}: Bets {}", format_amount(amt))
                } else if new_total > cur_max + 0.001 {
                    street_invested[idx] = new_total;
                    cur_max = new_total;
                    format!("{name}: Raises to {}", format_amount(new_total))
                } else {
                    street_invested[idx] = new_total;
                    format!("{name}: Calls {}", format_amount(amt))
                }
            }
        };

        let exhausted = !matches!(action.kind, RawActionKind::Fold | RawActionKind::Check)
            && stack > 0.0
            && prev_invested[idx] + street_invested[idx] >= stack - 0.001;
        let is_all_in = explicit_allin || exhausted;

        let final_line = if is_all_in {
            players[idx].is_all_in = true;
            if all_in_street.is_none() {
                all_in_street = Some(current_street.as_upper().to_string());
            }
            format!("{line} and is all-in")
        } else {
            line
        };
        push_line(current_street, final_line);
    }

    for i in 0..n {
        players[i].investment = prev_invested[i] + street_invested[i];
    }

    // Uncalled bet adjustment: if total invested exceeds the pot, the sole highest investor
    // receives the uncalled portion back.
    let total_invested: f64 = players.iter().map(|p| p.investment).sum();
    if draft.total_pot > 0.0 && total_invested > draft.total_pot + 0.001 {
        if let Some((max_idx, _)) = players
            .iter()
            .enumerate()
            .max_by(|(_, a), (_, b)| a.investment.total_cmp(&b.investment))
        {
            let excess = total_invested - draft.total_pot;
            if players[max_idx].investment >= excess {
                players[max_idx].investment -= excess;
            }
        }
    }

    for p in &mut players {
        p.net_profit = p.chips_won - p.investment;
    }

    // Heads-up the button is the small blind.
    if players.len() == 2 {
        for p in &mut players {
            if p.position == "BTN" {
                p.position = "SB".into();
            }
        }
    }

    // XML files omit an explicit "Shows" keyword; a showdown occurred when at least two active
    // players revealed hole cards.
    let revealed_active = players.iter().filter(|p| !p.folded && !p.cards.is_empty()).count();
    let went_to_showdown = draft.went_to_showdown || revealed_active >= 2;
    if went_to_showdown {
        for p in &mut players {
            if !p.folded {
                p.went_to_showdown = true;
            }
        }
    }

    let blinds = (draft.sb > 0.0 || draft.bb > 0.0).then(|| format!("{}/{}", format_amount(draft.sb), format_amount(draft.bb)));
    let structured_blinds = (draft.sb > 0.0 || draft.bb > 0.0).then_some(BlindsInfo {
        sb: draft.sb,
        bb: draft.bb,
        ante: draft.ante,
    });
    let id = draft
        .hand_id
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| content_id(&draft.raw_text));

    ParsedHand {
        id: Some(id),
        hand_id: draft.hand_id,
        game_id: draft.game_id.clone(),
        tournament_id: draft.game_id,
        game_name: draft.game_name.clone(),
        tournament_name: draft.game_name,
        table_id: draft.table_id,
        room: Some("iPoker".into()),
        game_mode: Some("Twister".into()),
        game_type: Some("Holdem NL".into()),
        game_variant: Some("HOLDEM".into()),
        limit_type: Some("NL".into()),
        currency: draft.currency.or_else(|| Some("EUR".into())),
        date_time: draft.date_time,
        buy_in: draft.buy_in,
        rake_per_player: draft.rake_per_player,
        prize_pool: draft.prize_pool,
        multiplier: draft.multiplier,
        position: draft.position,
        blinds,
        structured_blinds,
        ante: draft.ante,
        button_seat,
        total_pot: draft.total_pot,
        rake: draft.rake,
        player_count: players.len() as i32,
        flop: draft.flop,
        turn: draft.turn,
        river: draft.river,
        preflop_action: join_lines(&preflop_lines),
        flop_action: join_lines(&flop_lines),
        turn_action: join_lines(&turn_lines),
        river_action: join_lines(&river_lines),
        all_in_street,
        went_to_showdown,
        players,
        result: draft.raw_text,
        ..ParsedHand::default()
    }
}

// -------------------------------------------------------------------------------------------------
// Helpers
// -------------------------------------------------------------------------------------------------

fn normalize_card(token: &str) -> Option<String> {
    let t = token.trim();
    if t.is_empty() || t.eq_ignore_ascii_case("x") {
        return None;
    }
    let mut chars = t.chars();
    let suit = chars.next()?.to_ascii_lowercase();
    if !matches!(suit, 'c' | 'd' | 'h' | 's') {
        return None;
    }
    let rest = chars.as_str().to_ascii_uppercase();
    let rank = match rest.as_str() {
        "10" => 'T',
        s if s.len() == 1 => {
            let r = s.chars().next()?;
            if matches!(r, '2'..='9' | 'T' | 'J' | 'Q' | 'K' | 'A') {
                r
            } else {
                return None;
            }
        }
        _ => return None,
    };
    Some(format!("{rank}{suit}"))
}

fn normalize_cards(raw: &str) -> String {
    raw.split_whitespace().filter_map(normalize_card).collect::<Vec<_>>().join(" ")
}

fn extract_bracket_cards(line: &str) -> Option<String> {
    let captures = regex!(r"\[([^\]]+)\]").captures(line)?;
    let raw = captures[1].trim();
    let cards = normalize_cards(raw);
    (!cards.is_empty()).then_some(cards)
}

fn parse_amount(raw: &str) -> f64 {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '.' || *c == ',')
        .collect();
    if cleaned.is_empty() {
        return 0.0;
    }
    let normalized = match (cleaned.contains('.'), cleaned.rfind(',')) {
        (true, Some(_)) => cleaned.replace(',', ""),
        (false, Some(pos)) => {
            let after = &cleaned[pos + 1..];
            if after.len() == 3 {
                cleaned.replace(',', "")
            } else {
                cleaned.replace(',', ".")
            }
        }
        _ => cleaned,
    };
    normalized.parse().unwrap_or(0.0)
}

fn format_amount(v: f64) -> String {
    if (v - v.round()).abs() < 1e-6 {
        format!("{}", v.round() as i64)
    } else {
        let s = format!("{v:.2}");
        s.trim_end_matches('0').trim_end_matches('.').to_string()
    }
}

fn first_amount_in(text: &str) -> Option<f64> {
    let m = regex!(r"\d[\d.,]*").find(text)?;
    Some(parse_amount(m.as_str()))
}

fn detect_currency(text: &str) -> Option<&'static str> {
    if text.contains('€') {
        Some("EUR")
    } else if text.contains('$') {
        Some("USD")
    } else if text.contains('£') {
        Some("GBP")
    } else {
        None
    }
}

/// Parses `"€1.86 + €0.14"` (TXT) or `"0€ + 0,14€ + 1,86€"` (XML bounty + fee + buy-in)
/// into `(total_entry_cost, fee)`.
fn parse_buyin_parts(raw: &str) -> (f64, Option<f64>) {
    let parts: Vec<f64> = raw.split('+').map(parse_amount).collect();
    match parts.as_slice() {
        [] => (0.0, None),
        [single] => (*single, None),
        [buy, fee] => (entry_cost(*buy, *fee), Some((*buy).min(*fee))),
        [bounty, fee, buy] => (entry_cost(*bounty + *buy, *fee), Some(*fee)),
        many => {
            let sum: f64 = many.iter().sum();
            (((sum * 100.0).round() / 100.0), None)
        }
    }
}

fn format_date_time(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    for fmt in ["%Y-%m-%d %H:%M:%S", "%Y/%m/%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S"] {
        if let Ok(dt) = NaiveDateTime::parse_from_str(trimmed, fmt) {
            return Some(dt.format("%Y-%m-%d %H:%M:%S").to_string());
        }
    }
    None
}

// -------------------------------------------------------------------------------------------------
// Lightweight XML helpers (no external XML crate required for iPoker's flat schema)
// -------------------------------------------------------------------------------------------------

fn xml_unescape(raw: &str) -> String {
    if !raw.contains('&') {
        return raw.to_string();
    }
    let mut out = raw
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'");
    if out.contains("&#") {
        out = regex!(r"&#(\d+);")
            .replace_all(&out, |c: &regex::Captures| {
                c[1].parse::<u32>()
                    .ok()
                    .and_then(char::from_u32)
                    .map(|ch| ch.to_string())
                    .unwrap_or_else(|| c[0].to_string())
            })
            .into_owned();
    }
    out
}

fn xml_inner<'a>(xml: &'a str, tag: &str) -> Option<&'a str> {
    let open = format!("<{tag}");
    let start = xml.find(&open)?;
    let after_open = xml[start..].find('>')? + start + 1;
    let close = format!("</{tag}>");
    let end = xml[after_open..].find(&close)? + after_open;
    Some(&xml[after_open..end])
}

fn xml_tag_text(xml: &str, tag: &str) -> Option<String> {
    Some(xml_unescape(xml_inner(xml, tag)?.trim()))
}

fn xml_attr(tag_or_elem: &str, attr: &str) -> Option<String> {
    let header_end = tag_or_elem.find('>').unwrap_or(tag_or_elem.len());
    let header = &tag_or_elem[..header_end];
    let mut pos = 0;
    while let Some(rel) = header[pos..].find(attr) {
        let idx = pos + rel;
        let prev_ok = idx == 0 || header.as_bytes()[idx - 1].is_ascii_whitespace();
        let rest = &header[idx + attr.len()..];
        if prev_ok {
            let trimmed = rest.trim_start();
            if let Some(after_eq) = trimmed.strip_prefix('=') {
                let after_eq = after_eq.trim_start();
                if let Some(quote) = after_eq.chars().next().filter(|q| *q == '"' || *q == '\'') {
                    let val_start = &after_eq[1..];
                    if let Some(end) = val_start.find(quote) {
                        return Some(xml_unescape(&val_start[..end]));
                    }
                }
            }
        }
        pos = idx + attr.len();
    }
    None
}

fn xml_self_or_open_tags<'a>(xml: &'a str, tag: &str) -> Vec<&'a str> {
    let open = format!("<{tag} ");
    let mut out = Vec::new();
    let mut pos = 0;
    while let Some(rel) = xml[pos..].find(&open) {
        let start = pos + rel;
        let Some(end_rel) = xml[start..].find('>') else { break };
        out.push(&xml[start..start + end_rel + 1]);
        pos = start + end_rel + 1;
    }
    out
}

fn xml_elements<'a>(xml: &'a str, tag: &str) -> Vec<(&'a str, &'a str)> {
    let open = format!("<{tag} ");
    let close = format!("</{tag}>");
    let mut out = Vec::new();
    let mut pos = 0;
    while let Some(rel) = xml[pos..].find(&open) {
        let start = pos + rel;
        let Some(gt_rel) = xml[start..].find('>') else { break };
        let attrs = &xml[start..start + gt_rel + 1];
        let body_start = start + gt_rel + 1;
        let Some(close_rel) = xml[body_start..].find(&close) else { break };
        let body = &xml[body_start..body_start + close_rel];
        out.push((attrs, body));
        pos = body_start + close_rel + close.len();
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_ipoker_cards_and_amounts() {
        assert_eq!(normalize_cards("CQ SA"), "Qc As");
        assert_eq!(normalize_cards("S10 H2 H8"), "Ts 2h 8h");
        assert_eq!(normalize_cards("X X"), "");
        assert_eq!(parse_amount("€1,020.00"), 1020.0);
        assert_eq!(parse_amount("1 020"), 1020.0);
        assert_eq!(parse_amount("0,14€"), 0.14);
        assert_eq!(parse_buyin_parts("€1.86 + €0.14"), (2.0, Some(0.14)));
        assert_eq!(parse_buyin_parts("0€ + 0,14€ + 1,86€"), (2.0, Some(0.14)));
    }

    #[test]
    fn txt_and_xml_produce_equivalent_hands() {
        let txt = "\
GAME #9178858768 Version:26.7.1.25 Uncalled:Y Texas Hold'em NL  Tournament 2026-11-24 19:36:38/GMT
Table Info: Size: 3, Blinds: 10/20
Table Twister 2€, 1218544661, 1218544660 (Tournament: Twister 2€ Buy-In: €1.86 + €0.14)
Seat 3: P1 (€500.00 in chips)  DEALER
Seat 6: Hero (€500.00 in chips)
Seat 10: P3 (€500.00 in chips)
Hero: Post SB €10.00
P3: Post BB €20.00
*** HOLE CARDS ***
Dealt to Hero [CQ SA]
P1: Call €20.00
Hero: Raise (NF) €500.00
P3: Allin €480.00
P1: Fold
*** FLOP *** [D9 C9 C5]
*** TURN *** [H7]
*** RIVER *** [HA]
*** SUMMARY ***
Total pot €1,020.00 Rake €0.00
Hero: Shows [CQ SA] Two Pair, Aces and Nines
P3: Shows [C4 DA] Two Pair, Aces and Nines
Hero: wins €1,020.00";

        let xml = r#"<?xml version="1.0" encoding="utf-8"?>
<session sessioncode="5903930950">
 <general>
  <tablename>Twister 2€, 1218544661</tablename>
  <currency>EUR</currency>
  <nickname>Hero</nickname>
  <tournamentcode>1218544660</tournamentcode>
  <tournamentname>Twister 2€</tournamentname>
  <rewarddrawn>6€</rewarddrawn>
  <place>1</place>
  <buyin>0€ + 0,14€ + 1,86€</buyin>
 </general>
 <game gamecode="9178858768">
  <general>
   <startdate>2026-11-24 19:36:38</startdate>
   <smallblind>10</smallblind>
   <bigblind>20</bigblind>
   <players>
    <player bet="20" chips="500" dealer="1" name="P1" reg_code="" seat="3" win="0"/>
    <player bet="500" chips="500" dealer="0" name="Hero" reg_code="5903930950" seat="6" win="1 020"/>
    <player bet="500" chips="500" dealer="0" name="P3" reg_code="" seat="10" win="0"/>
   </players>
  </general>
  <round no="0">
   <action no="1" player="Hero" sum="10" type="1"/>
   <action no="2" player="P3" sum="20" type="2"/>
  </round>
  <round no="1">
   <cards player="P1" type="Pocket">X X</cards>
   <cards player="Hero" type="Pocket">CQ SA</cards>
   <cards player="P3" type="Pocket">C4 DA</cards>
   <action no="3" player="P1" sum="20" type="3"/>
   <action no="4" player="Hero" sum="500" type="23"/>
   <action no="5" player="P3" sum="480" type="7"/>
   <action no="6" player="P1" sum="0" type="0"/>
  </round>
  <round no="2"><cards type="Flop">D9 C9 C5</cards></round>
  <round no="3"><cards type="Turn">H7</cards></round>
  <round no="4"><cards type="River">HA</cards></round>
 </game>
</session>"#;

        let h_txt = IpokerParser.parse_file(txt).hands.remove(0);
        let h_xml = IpokerParser.parse_file(xml).hands.remove(0);

        assert_eq!(h_txt.id, h_xml.id);
        assert_eq!(h_txt.game_id, h_xml.game_id);
        assert_eq!(h_txt.table_id, h_xml.table_id);
        assert_eq!(h_txt.blinds, h_xml.blinds);
        assert_eq!(h_txt.buy_in, h_xml.buy_in);
        assert_eq!(h_txt.flop, Some("9d 9c 5c".into()));
        assert_eq!(h_txt.flop, h_xml.flop);
        assert_eq!(h_txt.turn, h_xml.turn);
        assert_eq!(h_txt.river, h_xml.river);
        assert_eq!(h_txt.preflop_action, h_xml.preflop_action);
        assert_eq!(h_txt.all_in_street.as_deref(), Some("PREFLOP"));
        assert_eq!(h_txt.all_in_street, h_xml.all_in_street);
        assert!(h_txt.went_to_showdown && h_xml.went_to_showdown);
        assert_eq!((h_xml.position, h_xml.prize_pool, h_xml.multiplier), (1, 6.0, 3));

        for (pt, px) in h_txt.players.iter().zip(h_xml.players.iter()) {
            assert_eq!((&pt.name, &pt.position, pt.is_hero, pt.is_all_in), (&px.name, &px.position, px.is_hero, px.is_all_in));
            assert_eq!((pt.investment, pt.chips_won, pt.net_profit), (px.investment, px.chips_won, px.net_profit));
        }
    }

    #[test]
    fn stack_exhaustion_without_allin_keyword_marks_all_in() {
        let txt = "\
GAME #1 Version:26.7.1.25 Uncalled:Y Texas Hold'em NL  Tournament 2026-11-24 19:48:08/GMT
Table Info: Size: 3, Blinds: 50/100
Table Twister 2€, 100, 200 (Tournament: Twister 2€ Buy-In: €1.86 + €0.14)
Seat 3: Villain (€535.00 in chips)  DEALER
Seat 10: Hero (€965.00 in chips)
Villain: Post SB €50.00
Hero: Post BB €100.00
*** HOLE CARDS ***
Dealt to Hero [C8 CQ]
Villain: Raise (NF) €535.00
Hero: Call €435.00
*** FLOP *** [D4 DJ DK]
*** TURN *** [DA]
*** RIVER *** [D9]
*** SUMMARY ***
Total pot €1,070.00 Rake €0.00
Villain: Shows [HQ H4] Flush, Ace High
Hero: Shows [C8 CQ] Flush, Ace High
Villain: wins €535.00
Hero: wins €535.00";

        let hand = IpokerParser.parse_file(txt).hands.remove(0);
        assert_eq!(hand.all_in_street.as_deref(), Some("PREFLOP"));
        assert!(hand.players[0].is_all_in, "Raise (NF) for exact stack is all-in");
        assert!(!hand.players[1].is_all_in);
        assert!(hand.preflop_action.contains("Villain: Raises to 535 and is all-in"));
        assert_eq!(hand.players[0].position, "SB");
        assert_eq!(hand.players[1].position, "BB");
    }

    #[test]
    fn uncontested_mucks_do_not_mark_showdown_and_uncalled_bets_are_refunded() {
        let txt = "\
GAME #2 Version:26.7.1.25 Uncalled:N Texas Hold'em NL  Tournament 2026-11-24 20:00:10/GMT
Table Info: Size: 3, Blinds: 20/40
Table Twister 2€, 100, 200 (Tournament: Twister 2€ Buy-In: €1.86 + €0.14)
Seat 3: Villain (€3.00 in chips)  DEALER
Seat 6: Hero (€1,497.00 in chips)
Villain: Post SB Allin €3.00
Hero: Post BB €40.00
*** HOLE CARDS ***
Dealt to Hero [S8 H6]
*** FLOP *** [D5 C5 CQ]
*** TURN *** [C2]
*** RIVER *** [CJ]
*** SUMMARY ***
Total pot €6.00 Rake €0.00
Villain: Shows [SQ S3] Two Pair, Queens and Fives
Hero: Mucks [S8 H6] One Pair, Fives
Villain: wins €6.00";
        let showdown_hand = IpokerParser.parse_file(txt).hands.remove(0);
        assert!(showdown_hand.went_to_showdown);
        assert_eq!(showdown_hand.players[1].investment, 3.0);
        assert_eq!(showdown_hand.players[1].net_profit, -3.0);

        let walk = "\
GAME #3 Version:26.7.1.25 Uncalled:Y Texas Hold'em NL  Tournament 2026-11-24 19:37:24/GMT
Table Info: Size: 3, Blinds: 10/20
Table Twister 2€, 100, 200 (Tournament: Twister 2€ Buy-In: €1.86 + €0.14)
Seat 3: Villain (€520.00 in chips)  DEALER
Seat 6: Hero (€980.00 in chips)
Villain: Post SB €10.00
Hero: Post BB €20.00
*** HOLE CARDS ***
Dealt to Hero [D5 S6]
Villain: Fold
*** SUMMARY ***
Total pot €20.00 Rake €0.00
Hero: Mucks [D5 S6]
Hero: wins €20.00";
        let walk_hand = IpokerParser.parse_file(walk).hands.remove(0);
        assert!(!walk_hand.went_to_showdown);
        assert!(walk_hand.players.iter().all(|p| !p.went_to_showdown));
        assert_eq!(walk_hand.players[0].net_profit, -10.0);
        assert_eq!(walk_hand.players[1].net_profit, 10.0);
    }
}
