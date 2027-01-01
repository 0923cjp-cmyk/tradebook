#!/bin/sh
# Builds atas/TradeBookATAS.dll. Needs a .NET SDK with the 8.0 reference pack (Ubuntu: dotnet-sdk-10.0 dotnet-targeting-pack-8.0).
# ATAS itself is not needed: the plugin is bound to a handful of public members, declared in tests/atas.
set -e
cd "$(dirname "$0")/.."
out=${1:-atas/TradeBookATAS.dll}; root=$(dirname "$(readlink -f "$(command -v dotnet)")"); work=$(mktemp -d)
csc="dotnet $(ls -d "$root"/sdk/*/Roslyn/bincore/csc.dll | tail -1)"
refs=$(for f in "$(ls -d "$root"/packs/Microsoft.NETCore.App.Ref/8.* | tail -1)"/ref/net8.0/*.dll; do printf -- '-r:%s ' "$f"; done)
make(){ $csc -nologo -noconfig -nostdlib -deterministic -langversion:latest -target:library -debug- -optimize+ "$@"; }
make $refs -out:"$work/OFT.Rendering.dll" tests/atas/Rendering.cs
make $refs -out:"$work/ATAS.DataFeedsCore.dll" tests/atas/Core.cs
make $refs -r:"$work/OFT.Rendering.dll" -r:"$work/ATAS.DataFeedsCore.dll" -out:"$work/ATAS.Indicators.dll" tests/atas/Indicators.cs
make $refs -r:"$work/OFT.Rendering.dll" -r:"$work/ATAS.DataFeedsCore.dll" -r:"$work/ATAS.Indicators.dll" -pathmap:"$PWD"=/tradebook -warnaserror -out:"$out" atas/src/TradeBookSync.cs atas/src/About.cs
rm -rf "$work"
