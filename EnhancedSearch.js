// ==UserScript==
// @name             WME Enhanced Search
// @namespace        https://greasyfork.org/en/users/166843-wazedev
// @version          2026.11.01.01
// @description      Enhances the search box to parse WME PLs and URLs from other maps to move to the location & zoom
// @author           WazeDev
// @match            https://www.waze.com/editor*
// @match            https://www.waze.com/*/editor*
// @match            https://beta.waze.com/editor*
// @match            https://beta.waze.com/*/editor*
// @exclude          https://www.waze.com/*user/editor*
// @exclude          https://www.waze.com/discuss/*
// @grant            GM_xmlhttpRequest
// @grant            unsafeWindow
// @connect          c.gle
// @connect          goo.gl
// @connect          google.com
// @connect          maps.apple
// @connect          maps.apple.com
// @require          https://greasyfork.org/scripts/24851-wazewrap/code/WazeWrap.js
// @require          https://cdn.jsdelivr.net/npm/@turf/turf@7/turf.min.js
// @contributionURL  https://github.com/WazeDev/Thank-The-Authors
// @downloadURL      https://update.greasyfork.org/scripts/381111/WME%20Enhanced%20Search.user.js
// @updateURL        https://update.greasyfork.org/scripts/381111/WME%20Enhanced%20Search.meta.js
// ==/UserScript==

/* global W */
/* ecmaVersion 2017 */
/* global $ */
/* global _ */
/* global WazeWrap */
/* global require */
/* global turf */
/* eslint curly: ["warn", "multi-or-nest"] */

(function() {
    'use strict';

    const scriptName = 'Enhanced Search';
    const scriptId = 'enh-search';
    const updateMessage = '<p style="font-weight:600; margin:4px 0 0 0;">New</p><ul style="margin:2px 0 8px 0; padding-left:18px;"><li style="margin-bottom:3px;">Paste a <b>node</b>, <b>map comment</b> or <b>restricted area</b> ID to find and select it.</li><li style="margin-bottom:3px;"><b>Plus Codes</b> are decoded locally - short codes use the map center.</li><li style="margin-bottom:3px;">More map links: <b>Google</b> &amp; <b>Apple</b> short links, Yandex, HERE, Mapillary, Wikimapia, Zoom Earth, Mapy.cz, NaviExpert, Nexar, ArcGIS.</li><li style="margin-bottom:3px;">DOT/511 links: 511NY, 511LA, 511WI, WV511, NM Roads, PennDOT, MS 511, MiDrive, iDriveArkansas, DelDOT, TranStar, DriveTexas, NY Orthos, Roadworks.</li></ul><p style="font-weight:600; margin:4px 0 0 0;">Improved</p><ul style="margin:2px 0 8px 0; padding-left:18px;"><li style="margin-bottom:3px;">Segment, place, node, comment and restricted area IDs can be found when not loaded*.</li><li style="margin-bottom:3px;">Regex highlight stays active while panning.</li><li style="margin-bottom:3px;">Fixed Bing Maps links that failed to parse.</li></ul><p style="font-size:0.85em; opacity:0.75; margin:0;">* Places, nodes, comments and restricted areas need a location in their edit history.</p>';

    var searchBoxTarget = "#search-autocomplete";

    let wmeSDK;
    unsafeWindow.SDK_INITIALIZED.then(() => {
        wmeSDK = getWmeSdk({ scriptId, scriptName });
        wmeSDK.Events.once({ eventName: 'wme-ready' }).then(async () => {
            for (let initCount = 1; initCount <= 100; initCount++) {
                if (WazeWrap?.Ready && $(`${searchBoxTarget}`).length > 0) return init();
                else if (initCount === 1) console.log('Enhanced Search: Waiting for WazeWrap...');

                await new Promise(r => setTimeout(r, 200));
            }
            console.error('Enhanced Search: WazeWrap loading failed. Giving up.');
        });
    });

    function init(){
        wmeSDK.Map.addLayer({
            layerName: scriptName,
            styleRules: [
                {
                    style: {
                        strokeColor: "#ee9900",
                        strokeDashstyle: "none",
                        strokeLinecap: "round",
                        strokeWidth: 18,
                        strokeOpacity: 0.55,
                        fill: false,
                        pointRadius: 6
                    },
                },
            ]
        });

        //init function in case we need to set up a tab for configuration.  I don't want to do it.  Don't make me.
        enhanceSearch();

        WazeWrap.Interface.ShowScriptUpdate("WME Enhanced Search", GM_info.script.version, updateMessage, "https://greasyfork.org/en/scripts/381111-wme-enhanced-search", "https://www.waze.com/discuss/t/script-wme-enhanced-search/208815");
    }

    var regexs = {
        'wazeurl': new RegExp('(?:http(?:s):\/\/)?(?:www\.|beta\.)?waze\.com\/(?:.*?\/)?(editor|livemap)[-a-zA-Z0-9@:%_\+,.~#?&\/\/=]*', "ig"),
        'gmapurl': new RegExp('(?:http(?:s):\/\/)?(?:www)?google\.com\/(?:.*?\/)?maps[-a-zA-Z0-9@:%_\+,.~#?&\/\/=]*', "ig"),
        'gmapurlold': new RegExp('(?:http(?:s):\\/\\/)?maps.google\\.com\\/(?:.*?\\/)?maps\\?ll=(-?\\d*.\\d*),(-?\\d*.\\d*)'),
        'bingurl': new RegExp('(?:http(?:s):\/\/)?(?:www)?bing\.com\/(?:.*?\/)?maps[-a-zA-Z0-9@:%_\+,.~#?&\/\/=]*'),
        'openstreetmapurl': new RegExp('(?:http(?:s):\/\/)?(?:www)?openstreetmap\.org\/(?:.*?\/)?#map[-a-zA-Z0-9@:%_\+,.~#?&\/\/=]*'),
        'openstreetmapurlold': new RegExp('(?:http(?:s):\\/\\/)?(?:www)?openstreetmap\\.org\\/index\\.html\\?mlat=(-?\\d*.\\d*)&mlon=(-?\\d*.\\d*)&zoom=(\\d+)'),
        'pluscodeurl': new RegExp('(?:http(?:s):\\/\\/)?plus\\.codes\\/([a-zA-Z0-9+%]*)'),
        'placeid': new RegExp('^\\s*\\d+\\.\\d+\\.\\d+\\s*$'),
        'segmentid': new RegExp('^\\s*\\d+(?:\\s*,\\s*\\d+)*\\s*$'),
        'mandrillappurl': new RegExp('(?:http(?:s):\/\/)?(?:www\.)?mandrillapp\.com\/(?:.*?\/)?www\.waze\.com[-a-zA-Z0-9@:%_\+,.~#?&\/\/=]*_(.*)', "ig"),
        'pluscode': new RegExp('[23456789CFGHJMPQRVWX]{2,8}\\+[23456789CFGHJMPQRVWX]{0,7}'),
        'regexHighlight': new RegExp('^(\\/.*?\\/i?)'),
        'livemapshareurlold' : new RegExp('(?:http(?:s):\\/\\/)?www.waze\\.com\/ul\\?ll=(-?\\d*.\\d*)(?:(?:%2C)|,)(-?\\d*.\\d*).*'),
        'livemapshareurl' : new RegExp('(?:http(?:s):\\/\\/)?www.waze\\.com\/.*\\?latlng=(-?\\d*.\\d*)(?:(?:%2C)|,)(-?\\d*.\\d*).*'),
        'ohgo': new RegExp('(?:http(?:s):\\/\\/)?(?:www\\.)?ohgo\\.com\\/.*\\?lt=(-?\\d*.\\d*)&ln=(-?\\d*.\\d*)&z=(\\d+)'),
        'viewissue': new RegExp('(?:http(?:s):\\/\\/)?(?:www\\.)?c\\.gle\\/([-a-zA-Z0-9]*)'),
        'gmapshorturl': new RegExp('(?:http(?:s):\\/\\/)?(?:maps\\.app\\.goo\\.gl|goo\\.gl\\/maps)\\/[-a-zA-Z0-9_]+'),
        'appleshorturl': new RegExp('(?:http(?:s):\\/\\/)?maps\\.apple\\/[a-zA-Z]\\/[a-zA-Z0-9_-]+'),
        'applemapurl': new RegExp('(?:http(?:s):\\/\\/)?maps\\.apple\\.com\\/[-a-zA-Z0-9@:%_\\+,.~#?&\\/=]*'),
        'yandexurl': new RegExp('(?:http(?:s):\\/\\/)?(?:www\\.)?yandex\\.[a-z.]+\\/maps[-a-zA-Z0-9@:%_\\+,.~#?&\\/=]*'),
        'hereurl': new RegExp('(?:http(?:s):\\/\\/)?(?:wego|share|www)\\.here\\.com\\/[-a-zA-Z0-9@:%_\\+,.~#?&\\/=]*'),
   };

/* otherMaps
   Links from other map sites (mostly the ones WME Open Other Maps opens) that carry plain lat/lon in the URL.
   Each entry needs a name and a match regex for the site, plus ONE way to read the location:
     lat / lon / zoom - separate regexes, each with one capture group (zoom is optional)
     coords           - one regex with named groups (?<lat>) (?<lon>) and optionally (?<zoom>), for formats like #lat,lon,zoom
     parse            - function(url) returning { lat, lon, zoom } for anything odder
   zoomOffset is added to the site's zoom.  Links are URL-decoded before matching, so %2C etc. are already plain characters.
   To add a site, copy an entry with the same URL layout and change the match regex.
*/
    const otherMaps = [
        // general maps
        { name: 'Mapillary', match: /mapillary\.com\/app/i, lat: /[?&]lat=(-?\d+\.?\d*)/, lon: /[?&]lng=(-?\d+\.?\d*)/, zoom: /[?&]z=(\d+\.?\d*)/ },
        { name: 'Wikimapia', match: /wikimapia\.org/i, lat: /[#&]lat=(-?\d+\.?\d*)/, lon: /[#&]lon=(-?\d+\.?\d*)/, zoom: /[#&]z=(\d+\.?\d*)/ },
        { name: 'Yandex Map Editor', match: /n\.maps\.yandex\.[a-z.]+/i, coords: /[?&]ll=(?<lon>-?\d+\.?\d*),(?<lat>-?\d+\.?\d*)/, zoom: /[?&]z=(\d+\.?\d*)/ },
        { name: 'Zoom Earth', match: /zoom\.earth/i, coords: /#(?<lat>-?\d+\.?\d*),(?<lon>-?\d+\.?\d*),(?<zoom>\d+\.?\d*)z/ },
        { name: 'Mapy.cz', match: /mapy\.(?:cz|com)/i, lat: /[?&]y=(-?\d+\.?\d*)/, lon: /[?&]x=(-?\d+\.?\d*)/, zoom: /[?&]z=(\d+\.?\d*)/ },
        { name: 'NaviExpert', match: /traffic\.naviexpert\.pl/i, coords: /[?&]cp=(?<lat>-?\d+\.?\d*),(?<lon>-?\d+\.?\d*),(?<zoom>\d+\.?\d*)/ },
        { name: 'Nexar CityStream', match: /citystream\.getnexar\.com/i, lat: /"lat":(-?\d+\.?\d*)/, lon: /"lng":(-?\d+\.?\d*)/, zoom: /[?&]zoom=(\d+\.?\d*)/ },
        { name: 'ArcGIS', match: /arcgis\.com/i, coords: /[?&]center=(?<lon>-?\d+\.?\d*),(?<lat>-?\d+\.?\d*)/, zoom: /[?&]level=(\d+\.?\d*)/ },

        // DOT / 511 sites
        { name: '511 (NY, LA, WI)', match: /(?:511ny\.org|511la\.org|511wi\.gov)/i, lat: /[?&](?:latitude|lat)=(-?\d+\.?\d*)/i, lon: /[?&](?:longitude|lng)=(-?\d+\.?\d*)/i, zoom: /[?&]zoom=(\d+\.?\d*)/i }, //newer links use lat/lng, older latitude/longitude
        { name: 'WV511', match: /wv511\.org/i, lat: /[?&]lat=(-?\d+\.?\d*)/, lon: /[?&]lng=(-?\d+\.?\d*)/, zoom: /[?&]zoom=(\d+\.?\d*)/ },
        { name: 'NM Roads', match: /nmroads\.com/i, lat: /[?&]Y=(-?\d+\.?\d*)/, lon: /[?&]X=(-?\d+\.?\d*)/, zoom: /[?&]zoom=(\d+\.?\d*)/ },
        { name: 'PennDOT OneMap', match: /gis\.penndot\.(?:pa\.)?gov\/OneMap/i, lat: /[?&]latitude=(-?\d+\.?\d*)/i, lon: /[?&]longitude=(-?\d+\.?\d*)/i },
        { name: 'MS 511', match: /mdottraffic\.com/i, lat: /[?&]lat=(-?\d+\.?\d*)/, lon: /[?&]lon=(-?\d+\.?\d*)/, zoom: /[?&]zoom=(\d+\.?\d*)/ },
        { name: 'MiDrive', match: /mdotjboss\.state\.mi\.us\/MiDrive/i, lat: /[?&]lat=(-?\d+\.?\d*)/, lon: /[?&]lon=(-?\d+\.?\d*)/, zoom: /[?&]zoom=(\d+\.?\d*)/ },
        { name: 'iDriveArkansas', match: /idrivearkansas\.com/i, lat: /[?&]lat=(-?\d+\.?\d*)/, lon: /[?&]lon=(-?\d+\.?\d*)/, zoom: /[?&]zoom=(\d+\.?\d*)/ },
        { name: 'DelDOT', match: /deldot\.gov\/map/i, lat: /[?&]lat=(-?\d+\.?\d*)/, lon: /[?&]lon=(-?\d+\.?\d*)/, zoom: /[?&]zoom=(\d+\.?\d*)/ },
        { name: 'Houston TranStar', match: /houstontranstar\.org/i, lat: /[?&]x=(-?\d+\.?\d*)/, lon: /[?&]y=(-?\d+\.?\d*)/, zoom: /[?&]z=(\d+\.?\d*)/ },
        { name: 'DriveTexas', match: /drivetexas\.org/i, parse: function(url){
            let m = url.match(/[?&]ll=(-?\d+\.?\d*),(-?\d+\.?\d*)/); //current links: ?ll=lon,lat&z=
            if(m)
                return { lon: m[1], lat: m[2], zoom: url.match(/[?&]z=(\d+\.?\d*)/)?.[1] };
            m = url.match(/#\/(\d+\.?\d*)\/(-?\d+\.?\d*)\/(-?\d+\.?\d*)/); //older links: #/zoom/lat/lon, zoom 4 lower than standard
            if(m)
                return { lat: m[2], lon: m[3], zoom: +m[1] + 4 };
            return null;
        } },
        { name: 'NY Orthos', match: /orthos\.dhses\.ny\.gov/i, lat: /[?&]lat=(-?\d+\.?\d*)/, lon: /[?&]long=(-?\d+\.?\d*)/, zoom: /[?&]zoom=(\d+\.?\d*)/ },
        { name: 'Roadworks', match: /roadworks\.org/i, lat: /[?&]lat=(-?\d+\.?\d*)/, lon: /[?&]lng=(-?\d+\.?\d*)/, zoom: /[?&]zoom=(\d+\.?\d*)/ },
    ];

/* parseOtherMap
   Checks the pasted text against the otherMaps table.  Jumps and returns true if a site matched and had coordinates.
*/
    function parseOtherMap(url){
        let decoded = url;
        try{
            decoded = decodeURIComponent(url);
        } catch(err){ } //not valid URI encoding - match against it as is

        for(let i=0; i < otherMaps.length; i++){
            const map = otherMaps[i];
            if(!decoded.match(map.match))
                continue;

            let loc = null;
            try{
                if(map.parse)
                    loc = map.parse(decoded);
                else if(map.coords){
                    const m = decoded.match(map.coords);
                    if(m)
                        loc = { lat: m.groups.lat, lon: m.groups.lon, zoom: m.groups.zoom ?? decoded.match(map.zoom)?.[1] };
                }
                else{
                    const lat = decoded.match(map.lat), lon = decoded.match(map.lon);
                    if(lat && lon)
                        loc = { lat: lat[1], lon: lon[1], zoom: map.zoom ? decoded.match(map.zoom)?.[1] : null };
                }
            } catch(err){
                console.log(err);
            }

            if(loc && loc.lat != null && loc.lon != null && !isNaN(+loc.lat) && !isNaN(+loc.lon)){
                const zoom = loc.zoom ? Math.round(+loc.zoom) + (map.zoomOffset || 0) : 17;
                jump4326(loc.lon, loc.lat, Math.max(12, Math.min(22, zoom)));
                return true;
            }
            console.log(`ES: recognized a ${map.name} link but couldn't find coordinates in it`);
            return false;
        }
        return false;
    }

    function enhanceSearch(){
        $(`${searchBoxTarget}`)[0].removeEventListener('paste', readPaste, false);
        $(`${searchBoxTarget}`)[0].addEventListener('paste', readPaste, false);
        $(`${searchBoxTarget}`).css({"border": "#2f799b 2px solid", "margin-right":"2px"});
        $(`${searchBoxTarget}`).on("dragover", function(event) {
            event.preventDefault();
            event.stopPropagation();
            $(`${searchBoxTarget}`)[0].value="";
        });
        $(`${searchBoxTarget}`).on("drop", function(event) {
            event.preventDefault();
            event.stopPropagation();
            drop(event);
        });

        $(`${searchBoxTarget}`).keyup(regexHighlight);

        // WME clears the search box when it loses focus (clicking the map to pan).  While a regex highlight is active, put the
        // regex back so the highlight keeps following the map and can still be cleared by clearing the box.
        $(`${searchBoxTarget}`)[0].shadowRoot.querySelector('#text-input').addEventListener('blur', function(){
            setTimeout(() => {
                const input = $(`${searchBoxTarget}`)[0].shadowRoot.querySelector('#text-input');
                if(activeRegexQuery && input.value !== activeRegexQuery)
                    input.value = activeRegexQuery;
            }, 100);
        });
    }

    function onScreen(obj) {
        const bbPoly = turf.bboxPolygon(wmeSDK.Map.getMapExtent());
        return turf.booleanIntersects(obj.geometry,bbPoly);
    }

    // SDK Events.on returns a function that removes the handler - keep them so the highlight can stop listening
    let highlightEventOffs = [];
    function registerHighlightEvents(){
        if(highlightEventOffs.length > 0)
            return;
        highlightEventOffs.push(wmeSDK.Events.on( { eventName: 'wme-map-move-end', eventHandler: regexHighlight } ));
        highlightEventOffs.push(wmeSDK.Events.on( { eventName: 'wme-map-zoom-changed', eventHandler: regexHighlight } ));
    }

    function unregisterHighlightEvents(){
        for(let i=0; i < highlightEventOffs.length; i++){
            if(typeof highlightEventOffs[i] === 'function')
                highlightEventOffs[i]();
        }
        highlightEventOffs = [];
    }

    let placesHighlighted = { ids: [], objectType: "venue" };
    let segmentsHighlighted = { ids: [], objectType: "segment" };
    let activeRegexQuery = ''; // the regex currently highlighted, so it can be restored when WME clears the box
    function regexHighlight(){
        let query = $(`${searchBoxTarget}`)[0].shadowRoot.querySelector('#text-input').value;
        const rawQuery = query;
        if(query?.length > 0 && query.match(regexs.regexHighlight)){
            let highlights=[];
            let regexFlag = "";

            if(query[query.length-1] === "i"){
                regexFlag = "i";
                query=query.slice(0, -1);
            }
            query = query.substring(1, query.length-1);

            if(query.length < 2)
                return;
            activeRegexQuery = rawQuery;
            registerHighlightEvents();

            placesHighlighted.ids = [];
            segmentsHighlighted.ids = [];

            let onscreenSegments = [];
            $.each(wmeSDK.DataModel.Segments.getAll(), function(k, v){
                if(onScreen(v))
                    onscreenSegments.push(v);
            });

            for(let i = 0; i < onscreenSegments.length; i++){
                if(onscreenSegments[i].primaryStreetId){
                    const st = wmeSDK.DataModel.Streets.getById( { streetId: onscreenSegments[i].primaryStreetId } );
                    if(st?.name?.match(new RegExp(query, regexFlag))){
                        highlights.push( { type: 'Feature', geometry: onscreenSegments[i].geometry, id: onscreenSegments[i].id });
                        segmentsHighlighted.ids.push(onscreenSegments[i].id);
                    }
                    else{
                        if(onscreenSegments[i].alternateStreetIds){
                            let alts = onscreenSegments[i].alternateStreetIds;
                            for(let j=0; j < alts.length; j++){
                                const altSt = wmeSDK.DataModel.Streets.getById( { streetId: alts[j] } );
                                if(altSt?.name?.match(new RegExp(query, regexFlag))){
                                    highlights.push( { type: 'Feature', geometry: onscreenSegments[i].geometry, id: onscreenSegments[i].id });
                                    segmentsHighlighted.ids.push(onscreenSegments[i].id);
                                    break;
                                }
                            }
                        }
                    }
                }
            }

            let onscreenVenues = [];
            $.each(wmeSDK.DataModel.Venues.getAll(), function(k, v){
                if(onScreen(v))
                    onscreenVenues.push(v);
            });

            for(let i = 0; i < onscreenVenues.length; i++){
                if(onscreenVenues[i].name?.match(new RegExp(query, regexFlag))){
                    highlights.push( { type: 'Feature', geometry: onscreenVenues[i].geometry, id: 0 });
                    placesHighlighted.ids.push(onscreenVenues[i].id);
                }
                else if(onscreenVenues[i].aliases){
                    let aliases = onscreenVenues[i].aliases;
                    for(let j=0; j< aliases.length; j++){
                        if(aliases[j].match(new RegExp(query, regexFlag))){
                            highlights.push( { type: 'Feature', geometry: onscreenVenues[i].geometry, id: 0 });
                            placesHighlighted.ids.push(onscreenVenues[i].id);
                            break;
                        }
                    }
                }
            }

            if($('#WMEES_regexCounts').length === 0){
                const counts = `<div id="WMEES_regexCounts" class="fa" style="background-color:white; top:${$(`${searchBoxTarget}`).height()}; width:100%; font-size:14px;"><span id="WMEES_roadcount" style="cursor:pointer;" class="fa-road">0</span><span id="WMEES_placecount" style="margin-left:8px; cursor:pointer;" class="fa-map-marker">0</span></div>`;
                //const el = $(`${searchBoxTarget}`)[0];
                const el = $('.secondary-toolbar')[0];
                $(el).prepend(counts);
                $('#WMEES_placecount').click(function(){
                    if(placesHighlighted.ids.length > 0)
                        wmeSDK.Editing.setSelection( { selection: placesHighlighted } );
                });

                $('#WMEES_roadcount').click(function(){
                    if(segmentsHighlighted.ids.length > 0)
                        wmeSDK.Editing.setSelection( { selection: segmentsHighlighted } );
                });
            }

            $('#WMEES_placecount').html(placesHighlighted.ids.length);
            $('#WMEES_roadcount').html(segmentsHighlighted.ids.length);

            if(highlights.length > 0) {
                wmeSDK.Map.removeAllFeaturesFromLayer( { layerName: scriptName });
                wmeSDK.Map.addFeaturesToLayer( { features: highlights, layerName: scriptName });
                }
            else { //nothing matches on screen - keep listening so matches highlight when the map moves to them
                wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: scriptName });
                //$('#WMEES_regexCounts').remove();
                }
        }
        else{
            activeRegexQuery = '';
            unregisterHighlightEvents();
            wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: scriptName });
            $('#WMEES_regexCounts').remove();
        }
    }

    function drop(ev) {
        ev.preventDefault();
        var data = ev.originalEvent.dataTransfer.getData("text");
        parsePaste(data);
    }

    async function readPaste(e){
        let pasteVal = e.clipboardData.getData('text'); //await navigator.clipboard.readText();
        if(!pasteVal.match(regexs.regexHighlight)) //don't try and parse if it matches the regex highlight format - it will match some weird stuff
            parsePaste(pasteVal);
    }

    async function parsePaste(pasteVal){
        let processed = false;
        let selection = { ids: [] };
        if(pasteVal.match(regexs.viewissue)){
            // the View Issue link in new UR emails is a c.gle URL. Fetch that to get the finalUrl, which should be a WME PL
            GM_xmlhttpRequest({
                method: 'GET',
                url: pasteVal,
                onload: function(res) {
                    parsePaste(res.finalUrl);
                },
                onerror: function(err) {
                    console.error('ES req: ', err); }
            });
            processed = true;
        }
        else if(pasteVal.match(regexs.gmapshorturl)){
            // maps.app.goo.gl share links redirect to the full Google Maps URL. Fetch to get the finalUrl and parse that.
            // decodeURIComponent handles the EU consent redirect, which carries the maps URL in an encoded continue= param
            GM_xmlhttpRequest({
                method: 'GET',
                url: pasteVal.match(regexs.gmapshorturl)[0],
                onload: function(res) {
                    console.log('ES short link resolved to: ' + res.finalUrl);
                    parsePaste(decodeURIComponent(res.finalUrl));
                },
                onerror: function(err) {
                    console.error('ES req: ', err); }
            });
            processed = true;
        }
        else if(pasteVal.match(regexs.appleshorturl)){
            // maps.apple short links redirect to a maps.apple.com place URL.  Sometimes that has a coordinate= param, sometimes only
            // a place-id - the place page includes place:location meta tags for link previews, so read those when the URL has no coordinates
            GM_xmlhttpRequest({
                method: 'GET',
                url: pasteVal.match(regexs.appleshorturl)[0],
                onload: function(res) {
                    console.log('ES short link resolved to: ' + res.finalUrl);
                    const lat = (res.responseText || '').match(/place:location:latitude"\s+content="(-?\d+\.?\d*)"/);
                    const lon = (res.responseText || '').match(/place:location:longitude"\s+content="(-?\d+\.?\d*)"/);
                    if(!res.finalUrl.match(/[?&](?:ll|coordinate|sll|center|q)=-?\d/) && lat && lon)
                        jump4326(lon[1], lat[1], 18);
                    else
                        parsePaste(decodeURIComponent(res.finalUrl));
                },
                onerror: function(err) {
                    console.error('ES req: ', err); }
            });
            processed = true;
        }
        else if(pasteVal.match(regexs.wazeurl)){
            let params = pasteVal.match(/lon=(-?\d*.\d*)&lat=(-?\d*.\d*)&zoom(?:Level)?=(\d+)/);
            let lon = pasteVal.match(/lon=(-?\d*.\d*)/)[1];
            let lat = pasteVal.match(/lat=(-?\d*.\d*)/)[1];
            let zoom = parseInt(pasteVal.match(/zoom(?:Level)?=(\d+)/)[1]);
            if(pasteVal.match(/zoom=/))
                zoom += 12;
            zoom = (Math.max(12,Math.min(22,zoom)));
            jump4326(lon, lat, zoom);
            if(pasteVal.match(/&segments=(.*)(?:&|$)/)){
                if(!$('#layer-switcher-group_road').prop('checked'))
                    $('#layer-switcher-group_road').click();
                if(!$('#layer-switcher-item_road').prop('checked'))
                    $('#layer-switcher-item_road').click();
            }
            if(pasteVal.match(/&segmentSuggestions=(.*)(?:&|$)/)){
                if(!$('#layer-switcher-group_road').prop('checked'))
                    $('#layer-switcher-group_road').click();
                if(!$('#layer-switcher-item_road').prop('checked'))
                    $('#layer-switcher-item_road').click();
            }
            if(pasteVal.match(/&venues=(.*)(?:&|$)/)){
                if(!$('#layer-switcher-group_places').prop('checked'))
                    $('#layer-switcher-group_places').click();
                if(!$('#layer-switcher-item_venues').prop('checked'))
                    $('#layer-switcher-item_venues').click();
                if(!$('#layer-switcher-item_residential_places').prop('checked'))
                    $('#layer-switcher-item_residential_places').click();
                if(!$('#layer-switcher-item_parking_places').prop('checked'))
                    $('#layer-switcher-item_parking_places').click();
            }
            if(pasteVal.match(/&mapUpdateRequest=(\d*)/)){
                if(!$('#layer-switcher-group_issues_tracker').prop('checked'))
                    $('#layer-switcher-group_issues_tracker').click();
            }
            if(pasteVal.match(/&mapProblem=(\d%2[a-zA-Z]\d*)/)){
                if(!$('#layer-switcher-group_issues_tracker').prop('checked'))
                    $('#layer-switcher-group_issues_tracker').click();
            }
            if(pasteVal.match(/&mapComments=(.*)(?:&|$)/)){
                if(!$('#layer-switcher-group_display').prop('checked'))
                    $('#layer-switcher-group_display').click();
                if(!$('#layer-switcher-item_map_comments').prop('checked'))
                    $('#layer-switcher-item_map_comments').click();
            }
            if(pasteVal.match(/&permanentHazards=(\d*)/)){
                if(!$('#layer-switcher-group_permanent_hazards').prop('checked'))
                    $('#layer-switcher-group_permanent_hazards').click();
            }

            WazeWrap.Model.onModelReady(async function(){
                await waitFeaturesLoaded();
                //Check for selected objects
                if(pasteVal.match(/&segments=(.*?)(?:$|&)/)){
                    let segs = pasteVal.match(/&segments=(.*?)(?:$|&)/)[1];
                    segs = segs.split(',');
                    selection.objectType = "segment";
                    for(let i=0; i <segs.length; i++) {
                        const s = wmeSDK.DataModel.Segments.getById( { segmentId: +segs[i] } );
                        if (s) { selection.ids.push(+segs[i]); }
                    }
                }
                if(pasteVal.match(/&segmentSuggestions=(.*?)(?:$|&)/)){
                    let segs = pasteVal.match(/&segmentSuggestions=(.*?)(?:$|&)/)[1];
                    selection.objectType = "segmentSuggestion";
                    segs = segs.split(',');
                    for(let i=0; i <segs.length; i++) {
                        if (W.model.segmentSuggestions.getObjectById(segs[i])) { selection.ids.push(+segs[i]); }
                    }
                }

                if(pasteVal.match(/&venues=(.*?)(?:&|$)/)){
                    let venues = pasteVal.match(/&venues=(.*?)(?:&|$)/)[1];
                    venues = venues.split(',');
                    selection.objectType = "venue";
                    for(let i=0; i <venues.length; i++) {
                        const v = wmeSDK.DataModel.Venues.getById( { venueId: venues[i] } );
                        if (v) { selection.ids.push(venues[i]); }
                    }
                }

                if(pasteVal.match(/&mapUpdateRequest=(\d*)/)){
                    const urid = pasteVal.match(/&mapUpdateRequest=(\d*)/)[1];
                    const ur = W.model.mapUpdateRequests.getObjectById(urid)
                    if (ur != null) {
                       W.problemsController.showProblem(ur, { showNext: false })
                    }
                }

                if(pasteVal.match(/&mapProblem=(\d%2[a-zA-Z]\d*)/)){
                    let mpid = pasteVal.match(/&mapProblem=(\d%2[a-zA-Z]\d*)/)[1];
                    mpid = decodeURIComponent(mpid);
                    const mp = W.model.mapProblems.getObjectById(mpid)
                    if (mp != null) {
                       W.problemsController.showProblem(mp, { showNext: false })
                    }
                }

                if(pasteVal.match(/&mapComments=(.*)(?:&|$)/)){
                    const mc = pasteVal.match(/&mapComments=(.*)(?:&|$)/)[1];
                    const m = wmeSDK.DataModel.MapComments.getById( { mapCommentId: mc } );
                    selection.objectType = "mapComment";
                    if (m) { selection.ids.push(mc); }
                }

                if(pasteVal.match(/&permanentHazards=(\d*)/)){
                    const hzid = pasteVal.match(/&permanentHazards=(\d*)/)[1];
                    selection.objectType = "permanentHazard";
                    // SDK - need way to verify its a valid hazard on screen
                    //const h = wmeSDK.DataModel.PermanentHazards.getById( { xxxId: +hzid } );
                    selection.ids.push(+hzid);

                }

                if (selection.ids.length > 0 ) {
                    wmeSDK.Editing.setSelection( { selection } );
                }

                setTimeout(() => {$(`${searchBoxTarget}`)[0].value = '';}, 100);
            }, true, this);
        }
        else if(pasteVal.match(regexs.livemapshareurlold)){
            let params = pasteVal.match(regexs.livemapshareurlold);
            jump4326(params[2], params[1], 6);
            processed = true;
        }
        else if(pasteVal.match(regexs.livemapshareurl)){
            let params = pasteVal.match(regexs.livemapshareurl);
            jump4326(params[2], params[1], 18);
            processed = true;
        }
        else if(pasteVal.match(regexs.gmapurlold)){
            let params = pasteVal.match(/maps\?ll=(-?\d*.\d*),(-?\d*.\d*)/);
            jump4326(params[2], params[1], 6);
            processed = true;
        }
        else if(pasteVal.match(regexs.gmapurl)){
            let zoom, lat, lon;
            let place = pasteVal.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/); //place links carry the pin location separate from the viewport center
            let query = pasteVal.match(/[?&](?:q|query|ll|center|destination)=(-?\d+\.\d+)(?:%2C|,)\s*(-?\d+\.\d+)/) //api=1 style links have no @
                     || pasteVal.match(/\/maps\/(?:search|place)\/(-?\d+\.\d+)(?:%2C|,)(?:\s|\+|%20)*(-?\d+\.\d+)/); //shared pins resolve to /maps/search/lat,+lon
            if(pasteVal.includes('@')){
                let params = pasteVal.split('@').pop().split(',');
                lat = params[0];
                lon = params[1];
                zoom = parseInt(params[2]);
                if (zoom > 50) { zoom = 18; } // if zoom arg is in meters, just use 18
            }
            if(place){
                lat = place[1];
                lon = place[2];
            }
            else if(!lat && query){
                lat = query[1];
                lon = query[2];
            }
            if(lat && lon){
                zoom = (Math.max(12,Math.min(22,zoom || 18)));
                jump4326(lon, lat, zoom);
                processed = true;
            }
            else
                console.log('ES: no coordinates found in Google Maps URL ' + pasteVal);
        }
        else if(pasteVal.match(regexs.bingurl)){
            let params = pasteVal.match(/[?&]cp=(-?\d*\.\d*)(?:~|%7E)(-?\d*\.\d*)/i);
            if(params){
                let lvl = pasteVal.match(/[?&]lvl=(\d+)/);
                let zoom = (Math.max(12,Math.min(22,(lvl ? parseInt(lvl[1]) : 18))));
                jump4326(params[2], params[1], zoom);
                processed = true;
            }
        }
        else if(pasteVal.match(regexs.openstreetmapurl)){
            let params = pasteVal.match(/#map=(\d+)\/(-?\d*.\d*)\/(-?\d*.\d*)/);
            let zoom = (Math.max(12,Math.min(22,(parseInt(params[1])))));
            jump4326(params[3], params[2], zoom);
            processed = true;
        }
        else if(pasteVal.match(regexs.openstreetmapurlold)){
            let params = pasteVal.match(/mlat=(-?\d*.\d*)&mlon=(-?\d*.\d*)&zoom=(\d+)/);
            jump4326(params[2], params[1], (Math.max(12,Math.min(22,(parseInt(params[3]))))));
            processed = true;
        }
        else if(pasteVal.match(regexs.applemapurl)){
            let params = pasteVal.match(/[?&](?:ll|coordinate|sll|center|q)=(-?\d+\.\d+)(?:%2C|,)\s*(-?\d+\.\d+)/);
            if(params){
                let z = pasteVal.match(/[?&]z=(\d+(?:\.\d+)?)/);
                let zoom = (Math.max(12,Math.min(22,(z ? Math.round(+z[1]) : 18))));
                jump4326(params[2], params[1], zoom);
                processed = true;
            }
        }
        else if(pasteVal.match(regexs.yandexurl)){
            // Yandex puts longitude first. pt= is the pin, ll= is the viewport center
            let params = pasteVal.match(/[?&]pt=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/) || pasteVal.match(/[?&]ll=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/);
            if(params){
                let z = pasteVal.match(/[?&]z=(\d+(?:\.\d+)?)/);
                let zoom = (Math.max(12,Math.min(22,(z ? Math.round(+z[1]) : 18))));
                jump4326(params[1], params[2], zoom);
                processed = true;
            }
        }
        else if(pasteVal.match(regexs.hereurl)){
            let params = pasteVal.match(/[?&]map=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)(?:(?:%2C|,)(\d+(?:\.\d+)?))?/) || pasteVal.match(/here\.com\/l\/(-?\d+\.\d+),(-?\d+\.\d+)/);
            if(params){
                let zoom = (Math.max(12,Math.min(22,(params[3] ? Math.round(+params[3]) : 18))));
                jump4326(params[2], params[1], zoom);
                processed = true;
            }
        }
        else if(parseOtherMap(pasteVal)){
            processed = true;
        }
        else if(pasteVal.match(regexs.ohgo)){
            let params = pasteVal.match(regexs.ohgo);
            jump4326(params[2], params[1], params[3]);
            processed = true;
        }
        else if(pasteVal.match(regexs.pluscodeurl)){
            let code = decodeURIComponent(pasteVal.match(regexs.pluscodeurl)[1]);
            processed = jumpPlusCode(code);
        }
        else if(pasteVal.match(regexs.pluscode)){ //plus code directly pasted
            processed = jumpPlusCode(pasteVal.match(regexs.pluscode)[0]);
        }
        else if(pasteVal.match(regexs.mandrillappurl)){
            let decoded = pasteVal.match(/(?:http(?:s):\/\/)?(?:www\.)?mandrillapp\.com\/(?:.*?\/)?www\.waze\.com[-a-zA-Z0-9@:%_\+,.~#?&\/\/=]*_(.*)/)[1];
            let url = atob(decoded).split(",")[0];
            processed = true;
            parsePaste(`https://www.waze.com/editor/${url}`);
        }
        else if(pasteVal.match(regexs.placeid)){ //Waze Place id pasted directly
            pasteVal = pasteVal.trim();
            const landmark = wmeSDK.DataModel.Venues.getById( { venueId: pasteVal } );
            if (landmark) {
                wmeSDK.Editing.setSelection( { selection: { ids: [pasteVal], objectType: 'venue' } } )
                processed = true;
            }
            else{ //use segmentFinder to find the venue, jump there & select
                try{
                    let result = await findByHistory(pasteVal, 'venue');
                    if(result){
                        jump4326(result.x, result.y, 18); //jumping to z18 to try and ensure all places are on screen, without zooming out too far
                        if(await waitForObject(() => wmeSDK.DataModel.Venues.getById( { venueId: pasteVal } ))){
                            $(`${searchBoxTarget}`)[0].value = '';
                            wmeSDK.Editing.setSelection( { selection: { ids: [pasteVal], objectType: 'venue' } } )
                        }
                    }
                }
                catch(err){
                    console.log(err);
                }
            }
        }
        else if(pasteVal.match(regexs.segmentid)){
            let segsArr = pasteVal.split(',');
            selection.objectType = "segment";
            for(let i=0; i <segsArr.length; i++) {
                const s = wmeSDK.DataModel.Segments.getById( { segmentId: +segsArr[i] } );
                if (s) { selection.ids.push(+segsArr[i]); }
            }
            if (selection.ids.length > 0 ) {
                wmeSDK.Editing.setSelection( { selection } );
            }
            else if(segsArr.length === 1 && selectOtherById(segsArr[0].trim())){
                processed = true;
            }
            else{
                //Couldn't find segment(s) - try to locate the first one and then select them all
                try{
                    let result = await findSegmentById(segsArr[0]);
                    if(result){
                        jump4326(result.x, result.y, 18); //jumping to z18 to try and ensure all segments are on screen, without zooming out too far
                        if(await waitForObject(() => wmeSDK.DataModel.Segments.getById( { segmentId: +segsArr[0] } ))){
                            for(let i=0; i <segsArr.length; i++) {
                                const s = wmeSDK.DataModel.Segments.getById( { segmentId: +segsArr[i] } );
                                if (s) { selection.ids.push(+segsArr[i]); }
                            }
                            $(`${searchBoxTarget}`)[0].value = '';
                            wmeSDK.Editing.setSelection( { selection } );
                        }
                    }
                    else if(segsArr.length === 1){ //not a segment - could be a node, map comment or restricted driving area somewhere else
                        const id = segsArr[0].trim();
                        const otherTypes = ['node', 'mapComment', 'restrictedDrivingArea'];
                        for(let i=0; i < otherTypes.length; i++){
                            result = await findByHistory(id, otherTypes[i]);
                            if(result){
                                jump4326(result.x, result.y, 18);
                                if(await waitForObject(() => selectOtherById(id))) //selectOtherById selects it once it has loaded
                                    $(`${searchBoxTarget}`)[0].value = '';
                                break;
                            }
                        }
                    }
                }
                catch(err){
                    console.log(err);
                }
            }
        }

        if(processed)
            setTimeout(function(){$(`${searchBoxTarget}`)[0].value = '';}, 50);
    }

/* findSegmentById
   Locates a segment that isn't loaded.  The SDK findSegment checks the data model first and then fetches the segment from the server,
   so it works anywhere, not just on screen.  Returns the segment's center as { x: lon, y: lat }, or null if it can't be found.
*/
    async function findSegmentById(segmentId){
        try{
            const seg = await wmeSDK.DataModel.Segments.findSegment( { segmentId: +segmentId } );
            if(!seg?.geometry)
                return null;
            const center = turf.centroid(seg.geometry).geometry.coordinates;
            return { x: center[0], y: center[1] };
        } catch(err){ //throws InvalidStateError if the segment doesn't exist
            console.log(err);
            return null;
        }
    }

/* findByHistory
   There is no SDK method to fetch a place, node, map comment or restricted driving area that isn't loaded, so this pulls the object's
   edit history and looks for a transaction that carries its geometry - the ADD, or any later UPDATE that moved it.  Transactions come
   back newest first, so the first geometry found is the current location.  Older objects may not have their ADD recorded, and only the
   first page of history is checked, so this returns null if no geometry is found.
   objectType: 'venue', 'node', 'mapComment' or 'restrictedDrivingArea'
*/
    async function findByHistory(objectId, objectType){
        const region = wmeSDK.Settings.getRegionCode();
        const prefix = (region === 'usa') ? '' : `${region}-`;
        try{
            const history = await $.get(`${location.origin}/${prefix}Descartes/app/ElementHistory?objectID=${encodeURIComponent(objectId)}&objectType=${objectType}`);
            const transactions = history?.transactions?.objects || [];
            for(let i=0; i < transactions.length; i++){
                const changes = transactions[i].objects || [];
                for(let j=0; j < changes.length; j++){
                    if(changes[j].objectType === objectType && String(changes[j].objectID) === String(objectId) && changes[j].newValue?.geometry){
                        const center = turf.centroid(changes[j].newValue.geometry).geometry.coordinates;
                        return { x: center[0], y: center[1] };
                    }
                }
            }
        } catch(err){
            console.log(err);
        }
        return null;
    }

/* selectOtherById
   A plain number that isn't a loaded segment could be a node, map comment or restricted driving area - they all use numeric IDs.
   Checks each type among the loaded objects and selects the first match.  These can't be located off screen like
   segments/places can with WazeWrap, so the object has to be loaded already.
*/
    function selectOtherById(id){
        const lookups = [
            { objectType: 'node', get: () => wmeSDK.DataModel.Nodes.getById( { nodeId: +id } ), selId: +id },
            { objectType: 'mapComment', get: () => wmeSDK.DataModel.MapComments.getById( { mapCommentId: id } ), selId: id },
            { objectType: 'restrictedDrivingArea', get: () => wmeSDK.DataModel.RestrictedDrivingAreas.getById( { restrictedDrivingAreaId: +id } ), selId: +id },
        ];
        for(let i=0; i < lookups.length; i++){
            let obj = null;
            try{
                obj = lookups[i].get();
            } catch(err){ //SDK throws for some types rather than returning null - treat as not found
                obj = null;
            }
            if(obj){
                wmeSDK.Editing.setSelection( { selection: { ids: [lookups[i].selId], objectType: lookups[i].objectType } } );
                return true;
            }
        }
        return false;
    }

/* decodePlusCode
   Decodes an Open Location Code (Plus Code) locally - no call to the plus.codes API.
   Full codes have 8 characters before the +. Short codes (2, 4 or 6 before the +) are missing their leading
   characters, so those are taken from the current map center and the result is moved to the nearest match.
   Returns { lat, lon, zoom } for the center of the code area, or null if it isn't a valid code.
*/
    const olcAlphabet = '23456789CFGHJMPQRVWX';
    const olcPairRes = [20, 1, 0.05, 0.0025, 0.000125];
    function decodePlusCode(code){
        code = code.trim().toUpperCase();
        const sepIndex = code.indexOf('+');
        if(sepIndex < 2 || sepIndex > 8 || sepIndex % 2 === 1)
            return null;
        const digits = code.replace('+', '');
        for(let i=0; i < digits.length; i++){
            if(olcAlphabet.indexOf(digits[i]) === -1)
                return null;
        }

        const padding = 8 - sepIndex; // number of leading characters missing from a short code
        let lat = -90, lon = -180, refLat, refLon;
        if(padding > 0){
            const extent = wmeSDK.Map.getMapExtent(); // [left, bottom, right, top]
            refLat = (extent[1] + extent[3]) / 2;
            refLon = (extent[0] + extent[2]) / 2;
            const res = olcPairRes[padding/2 - 1];
            lat = Math.floor((refLat + 90) / res) * res - 90;
            lon = Math.floor((refLon + 180) / res) * res - 180;
        }

        // pair section - alternating lat/lon digits, each pair 20x finer than the last
        let latRes = 0, lonRes = 0;
        const pairCount = Math.min(digits.length, 10 - padding);
        for(let i=0; i < pairCount; i++){
            const pos = i + padding;
            const res = olcPairRes[Math.floor(pos/2)];
            const val = olcAlphabet.indexOf(digits[i]);
            if(pos % 2 === 0){ lat += val * res; latRes = res; }
            else { lon += val * res; lonRes = res; }
        }

        // grid section - each digit splits the area into 5 rows x 4 columns
        let gLat = olcPairRes[4], gLon = olcPairRes[4];
        for(let i=pairCount; i < digits.length; i++){
            const val = olcAlphabet.indexOf(digits[i]);
            gLat /= 5;
            gLon /= 4;
            lat += Math.floor(val / 4) * gLat;
            lon += (val % 4) * gLon;
            latRes = gLat;
            lonRes = gLon;
        }

        lat += latRes / 2;
        lon += lonRes / 2;

        if(padding > 0){ // short code - shift to the area closest to the map center
            const res = olcPairRes[padding/2 - 1];
            const half = res / 2;
            if(lat > refLat + half && lat - res >= -90) lat -= res;
            else if(lat < refLat - half && lat + res <= 90) lat += res;
            if(lon > refLon + half) lon -= res;
            else if(lon < refLon - half) lon += res;
        }

        lat = Math.max(-90, Math.min(90, lat));
        if(lon > 180) lon -= 360;
        else if(lon < -180) lon += 360;

        const length = digits.length + padding;
        const zoom = length >= 10 ? 18 : (length >= 8 ? 16 : 12);
        return { lat, lon, zoom };
    }

    function jumpPlusCode(code){
        const loc = decodePlusCode(code);
        if(!loc)
            return false;
        jump4326(loc.lon, loc.lat, loc.zoom);
        return true;
    }

/* waitForObject
   After jumping to an object that wasn't loaded, polls until it shows up in the data model.  waitFeaturesLoaded can resolve before the
   Features request for the new area has even started, so checking for the object itself is more reliable.
   check: function that returns the object (or true) once it's loaded.  Resolves true when found, false after ~10 seconds.
*/
    async function waitForObject(check) {
        for(let count = 1; count <= 100; count++){
            try{
                if(check())
                    return true;
            } catch(err){ } //SDK getById can throw for objects that aren't loaded yet
            await new Promise(r => setTimeout(r, 100));
        }
        console.warn('ESrch - timeout waiting for object to load');
        return false;
    }

/* waitFeaturesLoaded
   when the map is moved and data needs to be loaded for the newly displayed area, WME makes a "Features" call to get specified
   map data to be displayed. When the features call is made, the "loadingFeatures" flag is set true and will turn false when the
   Features data is received and processed into the map data model.
*/
    async function waitFeaturesLoaded() {
        var count = 1;
        return new Promise(function (resolve) {
            var interval = setInterval(function () {
                const ldf = W.app.layout.model.attributes.loadingFeatures; // SDK - need access to this status
                count++;

                if (!ldf) {
                    clearInterval(interval);
                    resolve(null);
                }
                else if (count > 100) {
                    clearInterval(interval);;
                    console.warn('ESrch - timeout waiting for features loaded');
                    resolve(null)
                }
            }, 100);
        });
    }

    function jump4326(lon, lat, zoom){
        const lonLat = { lat: +lat, lon: +lon };
        if(zoom)
            wmeSDK.Map.setMapCenter({ lonLat, zoomLevel: zoom} );
        else
            wmeSDK.Map.setMapCenter({ lonLat} );

    }

})();
